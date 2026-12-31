import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { FakeWorkspace, GOOD_CODE } from '../fake-workspace.ts'
import { kill, processesOf, onWindows, powershell, traces } from '../e2e/machine.ts'
import { PLACES } from '../../src/install/places.ts'
import { madePdf } from '../made-files.ts'

const FILES = Number(process.argv[2] ?? 60000)
const base = onWindows ? 'C:\\Buero' : '/Users/Shared/Buero'
const root = path.join(base, 'Projekte')
const words = 'Brandschutz Statik Haustechnik Protokoll Angebot Kostenschätzung Türliste Geländer Stiegenhaus Außenanlagen'.split(' ')
const subs = ['01 Grundlagen', '03 Einreichung/Gutachten', '04 Ausführung/Pläne/alt', '05 Ausschreibung/LV/Angebote/2026', '06 Protokolle', '07 Fotos/2026-12-01']
let began = Date.now()
const dirs: string[] = []
for (let p = 0; p < 80; p += 1) for (const s of subs) { const d = path.join(root, `20${18 + (p % 9)}_${String(p).padStart(3, '0')} Größenstraße ${p}`, ...s.split('/')); fs.mkdirSync(d, { recursive: true }); dirs.push(d) }
for (let i = 0; i < FILES; i += 1) {
  const d = dirs[i % dirs.length]!, w = words[i % words.length]!, k = String(i).padStart(8, '0')
  if (i % 100 < 25) fs.writeFileSync(path.join(d, `${w}_${k}.pdf`), madePdf([{ text: [`Blatt ${k}`, 'Die Tuer T04 wird ausgefuehrt'] }]))
  else if (i % 100 < 50) fs.writeFileSync(path.join(d, `${w}_${k}.txt`), `${w} ${k}\nDie Tür T04 wird als EI2 30-C ausgeführt.\n`)
  else fs.writeFileSync(path.join(d, `${w}_${k}.${i % 2 ? 'dwg' : 'jpg'}`), 'x'.repeat(200))
}
const flat = path.join(root, '_Fotoarchiv'); fs.mkdirSync(flat)
for (let i = 0; i < 20000; i += 1) fs.writeFileSync(path.join(flat, `DSC${i}.jpg`), 'x')
const mess = path.join(root, '2099_999 Chaos & Söhne'); fs.mkdirSync(mess)
const raw = onWindows ? `\\\\?\\${mess}` : mess
const odd: [string, string | Buffer][] = [['Punkt am Ende.', 'Chaoswort'], ['Leerzeichen .txt ', 'Chaoswort'], ['CON.txt', 'Chaoswort'], ['Plan 🏠 final.txt', 'Chaoswort'], ['%20 %2F.txt', 'Chaoswort'], ['\u202egnp.exe.txt', 'Chaoswort'], ['U\u0308bersicht.txt', 'Chaoswort'], [`${'ü'.repeat(120)}.txt`, 'Chaoswort'], ['leer.pdf', ''], ['rauschen.pdf', Buffer.concat([Buffer.from('%PDF-1.7\n'), randomBytes(200000)])], ['kein zip.docx', randomBytes(9999)]]
for (const [name, content] of odd) try { fs.writeFileSync(`${raw}${path.sep}${name}`, content) } catch (error) { console.log('cannot make', JSON.stringify(name), (error as Error).message) }
try { fs.symlinkSync(base, path.join(mess, 'Link hinauf'), onWindows ? 'junction' : undefined); fs.symlinkSync(root, path.join(mess, 'Kreis'), onWindows ? 'junction' : undefined) } catch (error) { console.log(String(error)) }
let deep = raw; for (let i = 0; i < (onWindows ? 25 : 10); i += 1) { deep = `${deep}${path.sep}${String(i).padStart(2, '0')} Ausführungsplanung Geländer Stiegenhäuser`; fs.mkdirSync(deep) }
fs.writeFileSync(`${deep}${path.sep}tief.txt`, 'Tiefenwort')
console.log(`made ${FILES + 20000} files in ${(Date.now() - began) / 1000} s; deepest ${deep.length}`)

const places = PLACES('machine')
const programIn = (folder: string): string => { const at = path.resolve(folder); const p = path.join(at, fs.readdirSync(at).find((name) => name.startsWith(`file-server-${onWindows ? 'windows' : 'macos'}-${process.arch}`))!); fs.chmodSync(p, 0o755); return p }
const old = programIn('dist/old'), now = programIn('dist/new')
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
  const from = Date.now()
  const outcome = await Promise.race([workspace.ask(name, args, { seconds: 60 }).answer, sleep(90_000, 'NOTHING IN 90 s')])
  const text = JSON.stringify(outcome)
  console.log(`${name} ${JSON.stringify(args)} -> ${text.length > 420 ? `${text.slice(0, 300)} … ${text.slice(-120)}` : text} (${Date.now() - from} ms)`)
}
const memory = (): string => onWindows
  ? powershell(`Get-Process | Where-Object { $_.Path -like '*File Server*' } | ForEach-Object { "$($_.Id):$([int]($_.WorkingSet64/1MB))" }`).replace(/\s+/g, ' ')
  : processesOf(places).map(({ pid }) => `${pid}:${Math.round(Number(spawnSync('ps', ['-o', 'rss=', '-p', String(pid)], { encoding: 'utf8' }).stdout) / 1024)}`).join(' ')
const questions = async (): Promise<void> => {
  await ask('list', { folder: 'Projekte' })
  await ask('glob', { folder: 'Projekte', pattern: '*_00001234*' })
  await ask('grep', { folder: 'Projekte/2020_002 Größenstraße 2', pattern: 'T04' })
  await ask('grep', { folder: 'Projekte/2099_999 Chaos & Söhne', pattern: 'Chaoswort' })
  await ask('grep', { folder: 'Projekte/2099_999 Chaos & Söhne', pattern: 'Tiefenwort' })
}
console.log('===== the old program')
await run(old, ['connect', '--code', GOOD_CODE, '--folder', `Projekte=${root}`, '--hide', '99_Intern', '--workspace', workspace.url])
await run(old, ['install'])
await sleep(25_000)
console.log('version', workspace.syncs.at(-1)?.version, workspace.token.slice(0, 4)); await run(places.program, ['status'])
await questions()
console.log('===== the new one over it, as the installer does it')
const token = workspace.token
await run(now, ['status', '--json'])
await run(now, ['install'])
began = Date.now()
await sleep(15_000)
console.log('version', workspace.syncs.at(-1)?.version, 'connects', workspace.connects.length, 'token kept', token === workspace.token)
await questions()
let killed = false
for (let i = 0; i < 90; i += 1) {
  const { reading, version } = workspace.syncs.at(-1) as unknown as { reading: { files: number; waiting: number }; version: string }
  if (i % 6 === 0 || reading?.waiting === 0) console.log(`${Math.round((Date.now() - began) / 1000)} s`, version, JSON.stringify(reading), memory())
  if (!killed && reading && reading.waiting < 15000 && reading.waiting > 0) { killed = true; for (const { pid } of processesOf(places)) try { kill(pid) } catch {} console.log('killed everything') }
  if (reading?.waiting === 0 && reading.files > 1000 && i > 3) break
  await sleep(10_000)
}
await questions()
await ask('grep', { folder: 'Projekte', pattern: 'T04' })
await ask('grep', { folder: 'Projekte', pattern: '0000123\\d', mode: 'regex' })
await run(places.program, ['status'])
for (const file of ['service.log', 'file-server.log']) try { console.log(fs.readFileSync(path.join(places.dataFolder, 'log', file), 'utf8').slice(-2500)) } catch {}
await run(places.program, ['uninstall', '--yes']); await sleep(8000)
console.log('left', traces(places, 'machine'), 'files still there', fs.readdirSync(root).length)
process.exit(0)
