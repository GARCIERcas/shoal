const fs = require('node:fs/promises')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { randomUUID } = require('node:crypto')
const { stripVTControlCharacters } = require('node:util')

const MAX_FILE_BYTES = 1024 * 1024
const MAX_OUTPUT = 16_000
const COMMAND_TIMEOUT = 120_000
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

const success = (output) => ({ ok: true, output })
const failure = (output) => ({ ok: false, output })
const limitOutput = (text) => text.length > MAX_OUTPUT
  ? text.slice(0, MAX_OUTPUT) + '\n[Вывод сокращён]'
  : text

function stringArg(input, key) {
  if (typeof input[key] !== 'string') throw new Error('Ожидается строка в поле ' + key + '.')
  return input[key]
}

async function resolveTarget(root, requested, signal, create = false) {
  const segments = requested.split(/[\\/]/).filter((part) => part !== '.')
  if (requested !== '.' && segments.some((part) =>
    !part || part === '..' || /[:\x00-\x1f]/.test(part) || (process.platform === 'win32' && (
      /[<>|?*"]|[ .]$/.test(part) || /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(part)
    )),
  )) {
    throw new Error('Укажите относительный путь внутри рабочей папки.')
  }
  if (await fs.realpath(root) !== root) throw new Error('Рабочая папка изменилась. Выберите её заново.')
  let target = root
  for (const [index, segment] of segments.entries()) {
    signal.throwIfAborted()
    target = path.join(target, segment)
    const entry = await fs.lstat(target).catch((error) => {
      if (create && error.code === 'ENOENT') return null
      throw error
    })
    if (entry) {
      if (entry.isSymbolicLink()) throw new Error('Символические ссылки и точки соединения недоступны.')
    } else if (index < segments.length - 1) {
      signal.throwIfAborted()
      await fs.mkdir(target)
    }
  }
  return target
}

async function readText(target, signal) {
  const entry = await fs.lstat(target)
  if (!entry.isFile()) throw new Error('Ожидается обычный файл.')
  if (entry.size > MAX_FILE_BYTES) throw new Error('Размер файла превышает 1 МБ.')
  const buffer = await fs.readFile(target, { signal })
  if (buffer.length > MAX_FILE_BYTES || buffer.includes(0)) throw new Error('Файл слишком большой или содержит двоичные данные.')
  try {
    return { text: decoder.decode(buffer), mode: entry.mode & 0o777 }
  } catch {
    throw new Error('Файл должен быть в кодировке UTF-8.')
  }
}

async function writeText(target, content, signal, previous) {
  if (Buffer.byteLength(content) > MAX_FILE_BYTES) throw new Error('Размер файла превышает 1 МБ.')
  const temp = path.join(path.dirname(target), '.shoal-' + randomUUID() + '.tmp')
  try {
    await fs.writeFile(temp, content, { flag: 'wx', mode: previous?.mode, signal })
    if (previous) {
      await fs.chmod(temp, previous.mode)
      const current = await readText(target, signal)
      if (current.text !== previous.text || current.mode !== previous.mode) {
        throw new Error('Файл изменился во время правки. Прочитайте его заново.')
      }
    }
    signal.throwIfAborted()
    if (!previous) await fs.copyFile(temp, target, fs.constants.COPYFILE_EXCL)
    else await fs.rename(temp, target)
  } finally {
    await fs.rm(temp, { force: true })
  }
}

async function listDirectory(target, signal) {
  const directory = await fs.opendir(target)
  const list = []
  for await (const entry of directory) {
    signal.throwIfAborted()
    list.push(entry.name + (entry.isDirectory() ? '/' : entry.isSymbolicLink() ? ' @' : ''))
    if (list.length === 500) {
      list.push('[Достигнут лимит 500 записей]')
      break
    }
  }
  return limitOutput(list.join('\n') || 'Папка пуста.')
}

function runCommand(command, cwd, signal) {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const windows = process.platform === 'win32'
    const child = spawn(command, {
      cwd, shell: true, detached: !windows, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    })
    let output = ''
    let timedOut = false
    let stopping = false
    const collect = (chunk) => {
      if (output.length <= MAX_OUTPUT) output += chunk.slice(0, MAX_OUTPUT - output.length + 1)
    }
    const kill = () => {
      if (!child.pid || stopping) return
      stopping = true
      if (windows) {
        const killCommand = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe')
        const taskkill = spawn(killCommand, ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' })
        taskkill.on('error', () => child.kill())
        taskkill.on('close', (code) => {
          if (code !== 0) child.kill()
        })
      } else {
        try {
          process.kill(-child.pid, 'SIGKILL')
        } catch {
          child.kill()
        }
      }
    }
    const timer = setTimeout(() => {
      timedOut = true
      kill()
    }, COMMAND_TIMEOUT)
    signal.addEventListener('abort', kill, { once: true })
    child.stdout.setEncoding('utf8').on('data', collect)
    child.stderr.setEncoding('utf8').on('data', collect)
    child.once('error', reject)
    child.once('close', (code, childSignal) => {
      clearTimeout(timer)
      signal.removeEventListener('abort', kill)
      const status = timedOut ? 'Превышено время выполнения (120 с).' : code === null ? 'Сигнал: ' + childSignal : 'Exit code: ' + code
      resolve({
        ok: code === 0 && !timedOut && !signal.aborted,
        output: [stripVTControlCharacters(limitOutput(output.trimEnd())), status].filter(Boolean).join('\n'),
      })
    })
  })
}

async function executeTool(workspace, name, input, confirmCommand) {
  const { roots, controller: { signal } } = workspace
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Некорректные аргументы инструмента.')
  const root = Number.isInteger(input.root) ? roots[input.root] : undefined
  if (!root) throw new Error('Рабочая папка не выбрана.')
  if (!['list_directory', 'read_file', 'edit_file', 'create_file', 'run_command'].includes(name)) {
    throw new Error('Неизвестный инструмент.')
  }
  const requested = stringArg(input, 'path')
  const edit = name === 'edit_file' || name === 'create_file'
  if (edit && requested.split(/[\\/]/).some((part) => part.toLowerCase() === '.git')) {
    throw new Error('Служебные файлы Git нельзя редактировать напрямую.')
  }
  if (name === 'create_file' && Buffer.byteLength(stringArg(input, 'content')) > MAX_FILE_BYTES) {
    throw new Error('Размер файла превышает 1 МБ.')
  }
  const target = await resolveTarget(root, requested, signal, name === 'create_file')
  if (edit && target === root) throw new Error('Укажите путь к файлу внутри рабочей папки.')
  signal.throwIfAborted()
  switch (name) {
    case 'list_directory':
      return success(await listDirectory(target, signal))
    case 'read_file': {
      const { text } = await readText(target, signal)
      const lines = text.split(/\r?\n/)
      const start = input.start_line ?? 1
      const end = input.end_line ?? start + 199
      if (![start, end].every(Number.isSafeInteger) || start < 1 || end < start) throw new Error('Некорректный диапазон строк.')
      if (start > lines.length) return success('В файле ' + lines.length + ' строк.')
      const last = Math.min(end, start + 199, lines.length)
      const output = lines.slice(start - 1, last).map((line, i) => (start + i) + ' | ' + line).join('\n')
      return success('Строки ' + start + '–' + last + ' из ' + lines.length + '\n' + limitOutput(output))
    }
    case 'edit_file': {
      const oldText = stringArg(input, 'old_text')
      const newText = stringArg(input, 'new_text')
      if (!oldText.length) throw new Error('Укажите непустой фрагмент для замены.')
      const previous = await readText(target, signal)
      const { text } = previous
      const windowsLines = text.includes('\r\n') && !text.replace(/\r\n/g, '').includes('\n')
      const normalize = (value) => windowsLines ? value.replace(/\r?\n/g, '\r\n') : value
      const before = normalize(oldText)
      const at = text.indexOf(before)
      if (at < 0 || text.indexOf(before, at + 1) >= 0) throw new Error('Фрагмент для замены должен встречаться ровно один раз.')
      await writeText(target, text.slice(0, at) + normalize(newText) + text.slice(at + before.length), signal, previous)
      return success('Файл изменён: ' + requested)
    }
    case 'create_file':
      await writeText(target, input.content, signal)
      return success('Файл создан: ' + requested)
    case 'run_command': {
      const command = stringArg(input, 'command')
      if (!command.trim() || command.length > 2000 || /[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/.test(command)) {
        throw new Error('Укажите одну строку команды длиной до 2000 символов.')
      }
      if (!(await fs.lstat(target)).isDirectory()) throw new Error('Для команды укажите путь к папке.')
      if (!(await confirmCommand(command, target, signal))) return failure('Пользователь отклонил запуск команды.')
      const cwd = await resolveTarget(root, requested, signal)
      return runCommand(command, cwd, signal)
    }
  }
}

module.exports = { executeTool }
