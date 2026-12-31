/** A real NAS as Windows sees one: Samba on a Linux of its own beside this Windows. */
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { FakeWorkspace, GOOD_CODE } from '../fake-workspace.ts'
import { powershell } from '../e2e/machine.ts'
import { PLACES } from '../../src/install/places.ts'

const PERSON = 'buero'
const password = process.env.FILE_SERVER_TEST_PASSWORD!
const ps = (script: string): string => { try { return powershell(script, { PERSON, PW: password }) } catch (error) { return `FAILED ${(error as { stderr?: string }).stderr ?? error}` } }
const part = (name: string) => console.log(`\n===== ${new Date().toISOString().slice(11, 19)} ${name}`)
const linux = (script: string): string => { const { stdout, stderr } = spawnSync('wsl', ['-d', 'Ubuntu-24.04', '-u', 'root', '--', 'bash', '-s'], { input: script, encoding: 'utf8' }); return (stdout + stderr).trim() }
spawn('wsl', ['-d', 'Ubuntu-24.04', '-u', 'root', '--', 'sleep', 'infinity'], { stdio: 'ignore' })
part('prepare')
console.log(linux(`set -e
mkdir -p '/nas/Projekte/2024_017 Größenstraße/Pläne' '/nas/Projekte/Punkt am Ende.'
printf 'Die Tür T04 wird als EI2 30-C ausgeführt.\\n' > '/nas/Projekte/2024_017 Größenstraße/Protokoll.txt'
printf 'Die Tür T04.\\n' > '/nas/Projekte/2024_017 Größenstraße/Frage: ja?.txt'
printf 'Die Tür T04.\\n' > '/nas/Projekte/Punkt am Ende./a.txt'
for i in $(seq 1 12000); do mkdir -p "/nas/Projekte/2023_$((i%60)) Alt"; echo "Text $i" > "/nas/Projekte/2023_$((i%60)) Alt/n$i.txt"; done
mkdir -p /nas/Archiv; echo alt > /nas/Archiv/alt.txt; useradd -M ${PERSON}; chown -R ${PERSON} /nas
cat > /etc/samba/smb.conf <<X
[global]
  server string = nas
  map to guest = never
  log level = 1
[Projekte]
  path = /nas/Projekte
  valid users = ${PERSON}
  read only = no
[Archiv]
  path = /nas/Archiv
  valid users = ${PERSON}
X
printf '%s\\n%s\\n' '${password}' '${password}' | smbpasswd -s -a ${PERSON}
smbd -D
iptables -V`))
const address = linux(`ip -4 -o addr show eth0 | grep -oE 'inet [0-9.]+' | cut -d' ' -f2`)
console.log('nas at', address)
console.log(ps(`New-LocalUser -Name $env:PERSON -Password (ConvertTo-SecureString $env:PW -AsPlainText -Force) -PasswordNeverExpires | Out-Null
Add-Content C:\\Windows\\System32\\drivers\\etc\\hosts "\`n${address} buero-nas"; ipconfig /flushdns | Out-Null; Test-NetConnection buero-nas -Port 445 | Out-String`))
const share = '\\\\buero-nas\\Projekte'
const places = PLACES('machine')
const release = path.resolve('dist/test-releases/1')
const setupProgram = path.join(release, fs.readdirSync(release).find((name) => /^file-server-windows-.*\.exe$/.test(name))!)
const outputOf = (program: string, args: string[], env = {}): Promise<{ status: number | null; said: string }> => new Promise((done) => {
  const child = spawn(program, args, { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] })
  const patience = setTimeout(() => child.kill(), 180_000)
  let said = ''
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', (part: string) => (said += part))
  child.once('exit', (status) => { clearTimeout(patience); setTimeout(() => done({ status, said }), 200) })
})
const run = async (program: string, args: string[], env = {}): Promise<void> => {
  const from = Date.now()
  const { status, said } = await outputOf(program, args, env)
  console.log(`> ${args.join(' ')}
[${status}] ${said} (${Date.now() - from} ms)`)
}
const workspace = await new FakeWorkspace().start()
const ask = async (name: string, args: Record<string, unknown>): Promise<void> => {
  const began = Date.now()
  const outcome = await Promise.race([workspace.ask(name, args, { seconds: 60 }).answer, sleep(90_000, 'NOTHING IN 90 s')])
  console.log(`${name} ${JSON.stringify(args)} -> ${JSON.stringify(outcome).slice(0, 330)} (${Date.now() - began} ms)`)
}
const lastSync = (): void => console.log('sync says', JSON.stringify(workspace.syncs.at(-1)))
const all = async (): Promise<void> => {
  await Promise.all([
    ask('list', { folder: 'Projekte/2024_017 Größenstraße' }),
    ask('grep', { folder: 'Projekte/2024_017 Größenstraße', pattern: 'T04' }),
    ask('list', { folder: 'Archiv' }), ask('grep', { folder: 'Archiv', pattern: 'alt' }),
    ask('list', { folder: 'Lokal' }), ask('grep', { folder: 'Lokal', pattern: 'Lokalwort' }),
    ask('send', { folder: 'Projekte/2024_017 Größenstraße', path: 'Protokoll.txt', max_bytes: 100000 }),
  ])
  lastSync()
}
const recovers = async (): Promise<void> => {
  const began = Date.now()
  while (Date.now() - began < 180_000) {
    const outcome = await workspace.ask('list', { folder: 'Projekte/2024_017 Größenstraße' }, { seconds: 20 }).answer
    if (outcome.outcome === 'completed') break
    await sleep(1000)
  }
  console.log(`answers again after ${Date.now() - began} ms`)
  for (const wait of [0, 10_000, 15_000]) { await sleep(wait); lastSync() }
}
part('typed by somebody whose Windows does not know the NAS')
await run(setupProgram, ['connect', '--code', GOOD_CODE, '--folder', share, '--workspace', workspace.url], { FILE_SERVER_INSTALLS_NEXT: 'yes' })
part('from a letter this window does not see')
fs.mkdirSync('C:\\Lokal\\2024', { recursive: true }); fs.writeFileSync('C:\\Lokal\\2024\\hier.txt', 'Lokalwort')
console.log(ps(`net use ${share} $env:PW /user:$env:PERSON 2>&1 | Out-String
New-Item -Path HKCU:\\Network\\Y -Force | Out-Null; New-ItemProperty -Path HKCU:\\Network\\Y -Name RemotePath -Value '${share}' | Out-Null; Test-Path Y:\\`))
await run(setupProgram, ['connect', '--code', GOOD_CODE, '--folder', 'Y:\\', '--folder', '\\\\buero-nas\\Archiv', '--folder', 'C:\\Lokal', '--workspace', workspace.url], { FILE_SERVER_INSTALLS_NEXT: 'yes' })
await run(setupProgram, ['folders'])
await run(setupProgram, ['folders', 'add', 'X:\\Projekte'])
console.log(ps(`net use ${share} /delete /y; Remove-Item HKCU:\\Network\\Y -Recurse`))
part('from a letter')
console.log(ps(`net use Z: ${share} $env:PW /user:$env:PERSON /persistent:yes 2>&1 | Out-String`))
await run(setupProgram, ['connect', '--code', GOOD_CODE, '--folder', 'Z:\\', '--folder', '\\\\buero-nas\\Archiv', '--folder', 'C:\\Lokal', '--workspace', workspace.url], { FILE_SERVER_INSTALLS_NEXT: 'yes' })
part('as the system')
await run(setupProgram, ['install'])
await sleep(8_000); await all(); await run(places.program, ['status'])
part('as the account')
await run(setupProgram, ['install', '--account', PERSON], { FILE_SERVER_PASSWORD: password })
console.log(ps(`$d='${places.dataFolder}'; icacls $d /t /c | Out-String; (Get-ScheduledTaskInfo -TaskName '${places.service}').LastTaskResult; Get-Content (Join-Path $d 'log\\service.log') -Tail 20 -ErrorAction SilentlyContinue | Out-String`))
await sleep(8_000); await all(); await run(places.program, ['status'])
part('it drops while everything is read for the first time')
console.log(JSON.stringify(workspace.syncs.at(-1)?.reading))
linux('pkill smbd'); await sleep(25_000); lastSync()
linux('smbd -D')
for (let i = 0; i < 24 && (workspace.syncs.at(-1)?.reading?.waiting ?? 1) > 0; i += 1) { await sleep(10_000); if (i % 3 === 0) lastSync() }
lastSync()
part('names')
await ask('list', { folder: 'Projekte/Punkt am Ende.' }); await ask('grep', { folder: 'Projekte/Punkt am Ende.', pattern: 'T04' }); await ask('list', { folder: 'Projekte', limit: 5 })
part('the wire is cut: nothing answers')
linux('iptables -A INPUT -p tcp --dport 445 -j DROP; iptables -A OUTPUT -p tcp --sport 445 -j DROP; iptables -A INPUT -p icmp -j DROP')
for (let i = 0; i < 4; i += 1) { await all(); await sleep(4_000) }
await run(places.program, ['status'])
part('and it is back'); linux('iptables -F'); await recovers(); await all()
part('the NAS is stopped: refused')
linux('pkill smbd; sleep 1; pgrep smbd'); for (let i = 0; i < 2; i += 1) { await all(); await sleep(3_000) }
part('the program starts while it is stopped')
ps(`Get-Process | Where-Object { $_.Path -like '*File Server*' } | Stop-Process -Force; Start-ScheduledTask -TaskName '${places.service}'`)
await sleep(15_000); await all(); lastSync()
part('and it is back'); linux('smbd -D'); await recovers(); await all()
part('the password was changed on the NAS')
linux(`printf 'Other1!\\nOther1!\\n' | smbpasswd -s -a ${PERSON}; pkill smbd; sleep 1; smbd -D`)
await sleep(3_000); await all(); await run(places.program, ['status'])
part('logs')
for (const file of ['service.log', 'file-server.log']) { try { console.log(fs.readFileSync(path.join(places.dataFolder, 'log', file), 'utf8').slice(-3500)) } catch (error) { console.log(String(error)) } }
await run(places.program, ['uninstall', '--yes'])
process.exit(0)
