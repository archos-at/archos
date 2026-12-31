import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { FakeWorkspace, GOOD_CODE } from '../fake-workspace.ts'
import { powershell } from '../e2e/machine.ts'
import { PLACES } from '../../src/install/places.ts'
import { withFolder } from '../../src/config/config.ts'

const PERSON = 'probe-nas'
const password = process.env.FILE_SERVER_TEST_PASSWORD!
const ps = (script: string): string => { try { return powershell(script, { PERSON, PW: password }) } catch (error) { return `FAILED ${(error as { stderr?: string }).stderr ?? error}` } }
const part = (name: string) => console.log(`\n===== ${name}`)
const shown = (what: string, look: () => unknown): void => { const began = Date.now(); let said: unknown; try { said = look() } catch (error) { said = `${(error as Error).name} ${JSON.stringify(error)} ${(error as Error).message}` } console.log(what, '->', typeof said === 'string' ? said : JSON.stringify(said), `(${Date.now() - began} ms)`) }

const nas = 'C:\\NAS\\Projekte'
fs.mkdirSync(path.join(nas, '2024_017 Größenstraße', 'Pläne'), { recursive: true })
fs.writeFileSync(path.join(nas, '2024_017 Größenstraße', 'Protokoll.txt'), 'Die Tür T04 wird als EI2 30-C ausgeführt.\n')
part('prepare')
console.log(ps(`New-LocalUser -Name $env:PERSON -Password (ConvertTo-SecureString $env:PW -AsPlainText -Force) -PasswordNeverExpires | Out-Null
icacls C:\\NAS /inheritance:r /grant "$($env:PERSON):(OI)(CI)R" "*S-1-5-32-544:(OI)(CI)F" | Out-Null
New-SmbShare -Name Projekte -Path C:\\NAS\\Projekte -ReadAccess $env:PERSON | Out-String
Set-SmbServerConfiguration -EnableStrictNameChecking $false -Force
New-ItemProperty -Path HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Lsa -Name DisableLoopbackCheck -Value 1 -PropertyType DWord -Force | Out-Null
Add-Content C:\\Windows\\System32\\drivers\\etc\\hosts "\`n127.0.0.1 buero-nas"
ipconfig /flushdns | Out-Null
Get-Service LanmanServer | Out-String`))
const share = '\\\\buero-nas\\Projekte'
part('as an administrator without rights on the share')
shown('stat', () => fs.statSync(share).isDirectory())
shown('withFolder', () => withFolder([], { path: share }))
part('as somebody with rights')
console.log(ps('net use Z: \\\\buero-nas\\Projekte $env:PW /user:$env:PERSON /persistent:yes 2>&1 | Out-String; net use | Out-String; Get-ChildItem HKCU:\\Network | Out-String'))
for (const at of [share, `${share}\\`, 'Z:\\', 'Z:', 'Z:\\2024_017 Größenstraße', `${share}\\2024_017 größenstraße`, '\\\\127.0.0.1\\Projekte']) {
  shown(`native ${at}`, () => fs.realpathSync.native(at))
  shown(`js real ${at}`, () => fs.realpathSync(at))
  shown(`withFolder ${at}`, () => withFolder([], { path: at }))
}
shown('ids', () => { const s = fs.lstatSync(`${share}\\2024_017 Größenstraße`, { bigint: true }); return `${s.dev} ${s.ino} ${s.birthtimeNs}` })
shown('dirents', () => fs.readdirSync(share, { withFileTypes: true }).map((e) => [e.name, e.isDirectory()]))

const places = PLACES('machine')
const release = path.resolve('dist/test-releases/1')
const setupProgram = path.join(release, fs.readdirSync(release).find((name) => /^file-server-windows-.*\.exe$/.test(name))!)
const run = (program: string, args: string[], env = {}): void => {
  const began = Date.now()
  const { status, stdout, stderr } = spawnSync(program, args, { encoding: 'utf8', env: { ...process.env, ...env }, timeout: 180_000 })
  console.log(`> ${args.join(' ')}\n[${status}] ${stdout}${stderr} (${Date.now() - began} ms)`)
}
const workspace = await new FakeWorkspace().start()
const ask = async (name: string, args: Record<string, unknown>): Promise<void> => {
  const began = Date.now()
  const outcome = await Promise.race([workspace.ask(name, args, { seconds: 60 }).answer, sleep(90_000, 'NOTHING IN 90 s')])
  console.log(`${name} ${JSON.stringify(args)} -> ${JSON.stringify(outcome).slice(0, 500)} (${Date.now() - began} ms)`)
}
const state = (): void => run(places.program, ['status', '--json'])
const all = async (): Promise<void> => {
  await ask('list', { folder: 'Projekte' })
  await ask('grep', { folder: 'Projekte/2024_017 Größenstraße', pattern: 'T04', output_mode: 'content' })
  await ask('send', { folder: 'Projekte/2024_017 Größenstraße', path: 'Protokoll.txt', max_bytes: 100000 })
  console.log('sync says', JSON.stringify(workspace.syncs.at(-1)))
}
part('installed for the computer, from the letter')
run(setupProgram, ['connect', '--code', GOOD_CODE, '--folder', 'Projekte=Z:\\', '--workspace', workspace.url], { FILE_SERVER_INSTALLS_NEXT: 'yes' })
run(setupProgram, ['install'])
await sleep(12_000)
state(); await all()
part('installed with the account')
run(setupProgram, ['install', '--account', PERSON], { FILE_SERVER_PASSWORD: password })
await sleep(12_000)
state(); await all()
part('the server goes away: refused')
console.log(ps('Stop-Service LanmanServer -Force; Get-Service LanmanServer | Out-String'))
for (let i = 0; i < 3; i += 1) { await all(); await sleep(5_000) }
state()
part('it comes back')
console.log(ps('Start-Service LanmanServer; Get-SmbShare Projekte | Out-String'))
await sleep(10_000); await all(); await sleep(10_000); await all(); state()
part('the machine is off: nobody answers')
console.log(ps(`(Get-Content C:\\Windows\\System32\\drivers\\etc\\hosts) -replace '127.0.0.1 buero-nas', '192.0.2.1 buero-nas' | Set-Content C:\\Windows\\System32\\drivers\\etc\\hosts
ipconfig /flushdns | Out-Null; Restart-Service LanmanServer -Force; Get-SmbShare Projekte | Out-String`))
for (let i = 0; i < 3; i += 1) { await all(); await sleep(5_000) }
state()
part('it is on again')
console.log(ps(`(Get-Content C:\\Windows\\System32\\drivers\\etc\\hosts) -replace '192.0.2.1 buero-nas', '127.0.0.1 buero-nas' | Set-Content C:\\Windows\\System32\\drivers\\etc\\hosts; ipconfig /flushdns | Out-Null`))
await sleep(10_000); await all(); await sleep(20_000); await all(); state()
part('logs')
for (const file of ['service.log', 'file-server.log']) { try { console.log(fs.readFileSync(path.join(places.dataFolder, 'log', file), 'utf8').slice(-5000)) } catch (error) { console.log(String(error)) } }
part('removed')
run(places.program, ['uninstall', '--yes'])
process.exit(0)
