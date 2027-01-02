/** Opens a real build the way somebody double-clicks it: a window with the page, no console, and nothing left once it is closed. `--release` is a folder build.mjs wrote. */
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { PRODUCT_NAME } from '../../src/config/product.ts'
import { GOOD_CODE } from '../fake-workspace.ts'
import { onWindows, powershell, until } from './machine.ts'

const onMac = process.platform === 'darwin'
const { values: options } = parseArgs({ options: { release: { type: 'string' } } })
const release = resolve(options.release!)
const downloads = mkdtempSync(join(tmpdir(), 'downloads-'))
const downloaded = readdirSync(release).find((name) => (onMac ? /^file-server-macos-.*\.zip$/ : /^file-server-(windows|linux)-/).test(name))!

interface Shown {
  pid: number
  command: string
  /** Of its window, on Windows. */
  title: string
}

function processes(): Shown[] {
  if (onWindows)
    return JSON.parse(
      powershell(`$titles = @{}; Get-Process | ForEach-Object { $titles[$_.Id] = $_.MainWindowTitle }
ConvertTo-Json -Compress @(Get-CimInstance Win32_Process | Where-Object CommandLine | ForEach-Object { @{ pid = $_.ProcessId; command = $_.CommandLine; title = [string]$titles[[int]$_.ProcessId] } })`),
    ) as Shown[]
  const rows = execFileSync('ps', ['-axww', '-o', 'pid=,command='], { encoding: 'utf8' }).split('\n')
  return rows.map((row) => /^\s*(\d+)\s+(.*)$/.exec(row)).flatMap((found) => (found ? [{ pid: Number(found[1]), command: found[2]!, title: '' }] : []))
}

const program = onMac ? `${PRODUCT_NAME} File Server.app/Contents/MacOS/file-server` : `Setup-${GOOD_CODE}`
const ours = () => processes().filter(({ command }) => command.includes(program))
const browser = () => processes().find(({ command, title }) => /--app="?http:\/\/127\.0\.0\.1:/.test(command) && !command.includes('--type=') && (!onWindows || title.includes(PRODUCT_NAME)))

function isAskedFor({ command }: Shown): boolean {
  const port = Number(/--app="?http:\/\/127\.0\.0\.1:(\d+)/.exec(command)![1]!)
  const theirEnd = `:${port.toString(16).toUpperCase().padStart(4, '0')}`
  return ['/proc/net/tcp', '/proc/net/tcp6'].some((table) => readFileSync(table, 'utf8').split('\n').some((row) => row.trim().split(/\s+/)[2]?.endsWith(theirEnd)))
}

if (onMac) {
  execFileSync('ditto', ['-xk', join(release, downloaded), downloads])
  const app = join(downloads, `${PRODUCT_NAME} File Server.app`)
  execFileSync('codesign', ['--verify', '--deep', '--strict', app], { stdio: 'inherit' })
  execFileSync('open', [app])
  const { found: question } = await until('the Mac asks for an administrator', 60, () => processes().find(({ command }) => /osascript .*with administrator privileges/.test(command)))
  process.kill(question.pid)
} else {
  const path = join(downloads, `${program}${onWindows ? '.exe' : ''}`)
  copyFileSync(join(release, downloaded), path)
  chmodSync(path, 0o755)
  if (onWindows) powershell(`$first = Start-Process -FilePath $env:SETUP -PassThru; if (-not $first.WaitForExit(120000)) { throw 'The first console stays open' }`, { SETUP: path })
  else spawn(path, { stdio: 'inherit' })
}

const { found: setup } = await until('the setup runs', 60, () => ours()[0])
if (onWindows) assert.equal(setup.title, '', 'the setup itself shows no console')
if (onMac) {
  const { found: page } = await until('the page is served', 60, () => /127\.0\.0\.1:\d+/.exec(execFileSync('sh', ['-c', `lsof -a -p ${setup.pid} -iTCP -sTCP:LISTEN -P -n || true`], { encoding: 'utf8' }))?.[0])
  assert.equal((await fetch(`http://${page}/`)).status, 403, 'only the browser that came with the address is let in')
  process.kill(setup.pid, 'SIGINT')
} else {
  const { found: window, seconds } = await until('a window of its own has asked for the page', 60, () => {
    const shown = browser()
    return shown && (onWindows || isAskedFor(shown)) ? shown : undefined
  }).catch((error: unknown) => {
    console.error(processes().filter(({ command }) => /user-data-dir|xdg-open/.test(command)))
    throw error
  })
  console.log(`ok  the window is there after ${seconds.toFixed(1)} s`)
  if (!onWindows) await sleep(1000)
  const profile = /--user-data-dir=(?:"([^"]+)"|(\S+))|"--user-data-dir=([^"]+)"/.exec(window.command)?.slice(1).find(Boolean)
  assert(profile && existsSync(profile), 'it has a profile of its own')
  if (onWindows) powershell(`if (-not (Get-Process -Id ${window.pid}).CloseMainWindow()) { throw 'The window cannot be closed' }`)
  else process.kill(window.pid, 'SIGTERM')
  await until('its profile is gone', 30, () => !existsSync(profile))
}
await until('nothing of the setup is left', 30, () => ours().length === 0)
rmSync(downloads, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
console.log('ok  opened by a double-click, and gone once it was closed')
process.exit(0)
