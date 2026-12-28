/**
 * Measures the program on an archive of the size an office has.
 *
 *   node tests/measure.ts <empty folder> [files]
 *
 * Makes the archive there once and keeps it. Run it with the processes and the memory it may have capped.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { start } from '../src/server.ts'
import { madePdf } from './made-files.ts'

const [, , base = '', wanted = '300000'] = process.argv
if (!base) throw new Error('node tests/measure.ts <empty folder> [files]')
const archive = path.join(base, 'Projekte')
const data = path.join(base, 'data')
const PROJECTS = 150
const FOLDERS = 40
const files = Number(wanted)

const words = 'Die Tür zum Stiegenhaus wird nach Angabe der Behörde brandhemmend ausgeführt und im Protokoll der Besprechung vermerkt Größe Höhe Maßnahme Schnitt Ansicht Grundriss Estrich Dämmung'.split(' ')
const sentence = (seed: number): string => Array.from({ length: 400 }, (_, index) => words[(seed * 31 + index * 17 + ((seed * index) % 7)) % words.length]).join(' ')

if (!existsSync(archive)) {
  const each = Math.ceil(files / PROJECTS / FOLDERS)
  for (let project = 0; project < PROJECTS; project += 1) {
    for (let folder = 0; folder < FOLDERS; folder += 1) {
      const at = path.join(archive, `2024_${String(project).padStart(3, '0')} Größenstraße`, `Pläne ${folder % 8}`, `Stand ${folder}`)
      mkdirSync(at, { recursive: true })
      for (let index = 0; index < each; index += 1) {
        const number = (project * FOLDERS + folder) * each + index
        if (index % 6 === 0) writeFileSync(path.join(at, `Protokoll ${number}.txt`), `${sentence(number)} T${number}`)
        else writeFileSync(path.join(at, `S-${number}_${'ABCDE'[index % 5]}.${index % 2 ? 'dwg' : 'jpg'}`), '')
      }
    }
  }
}

const plans = path.join(base, 'Große')
if (!existsSync(plans)) {
  mkdirSync(plans)
  const lines = `${'q 0.5 w 1 0 0 1 5 5 cm 10.25 10.5 m 200.75 200.125 l S Q\n'.repeat(400_000)}`
  const plan = (times: number): Buffer => madePdf([{ content: Buffer.from(`${lines.repeat(times)}BT /F1 9 Tf 50 50 Td (Plan S-101 Schnitt) Tj ET`) }])
  writeFileSync(path.join(plans, 'Plan 24 MB Linien.pdf'), plan(1))
  writeFileSync(path.join(plans, 'Plan 120 MB Linien.pdf'), plan(5))
  writeFileSync(path.join(plans, 'Plansatz 400 MB.pdf'), madePdf([{ text: ['Planverzeichnis Lindengasse'] }, 'scan'], { ballast: 400 * 1024 * 1024 }))
  writeFileSync(path.join(plans, 'Bericht 500 Seiten.pdf'), madePdf(Array.from({ length: 500 }, (_, index) => ({ text: Array.from({ length: 45 }, (__, line) => sentence(index * 50 + line).slice(0, 90)) }))))
  writeFileSync(path.join(plans, 'Scan 200 Seiten.pdf'), madePdf(Array.from({ length: 200 }, () => 'scan' as const)))
}

rmSync(data, { recursive: true, force: true })
const server = start({ folders: [{ name: 'Projekte', path: archive, saves: false }, { name: 'Plans', path: plans, saves: false }], dataFolder: data, readAhead: false, log: console.error })

let longestStall = 0
let last = performance.now()
setInterval(() => {
  longestStall = Math.max(longestStall, performance.now() - last - 10)
  last = performance.now()
}, 10).unref()

/** The most each living helper has ever held. Linux tells it. */
function helpersHeld(): string {
  const held: number[] = []
  for (const entry of process.platform === 'linux' ? readdirSync('/proc') : []) {
    try {
      if (!/^\d+$/.test(entry) || !new RegExp(`\\) \\S ${process.pid} `).test(readFileSync(`/proc/${entry}/stat`, 'utf8'))) continue
      held.push(Math.round(Number(/VmHWM:\s+(\d+)/.exec(readFileSync(`/proc/${entry}/status`, 'utf8'))?.[1] ?? 0) / 1000))
    } catch {
      // It ended meanwhile.
    }
  }
  return held.join(' + ')
}

const memoryOf = (): string => `${Math.round(process.memoryUsage.rss() / 1e6)} MB, helpers at most ${helpersHeld()} MB`

async function timed(what: string, name: string, args: Record<string, unknown>, seconds = 120): Promise<Record<string, unknown>> {
  longestStall = 0
  last = performance.now()
  const began = performance.now()
  const answer = await server.callTool(name, args, { deadline: new Date(Date.now() + seconds * 1000) })
  const took = performance.now() - began
  const { total, searched, complete, not_read_yet: left } = answer as { total?: number; searched?: number; complete?: boolean; not_read_yet?: { count: number } }
  console.log(`${what.padEnd(58)} ${(took / 1000).toFixed(2).padStart(7)} s  main thread held ${Math.round(longestStall)} ms, ${memoryOf()}  ${JSON.stringify({ total, searched, complete, left: left?.count })}`)
  return answer
}

const PROJECT = 'Projekte/2024_017 Größenstraße'
await timed('first list of a project', 'list', { folder: PROJECT })
await timed('list of all projects, with their files counted', 'list', { folder: 'Projekte' })
await timed('glob over everything', 'glob', { folder: 'Projekte', pattern: '*S-1234*' })
await timed('glob over everything, 5000 rows', 'glob', { folder: 'Projekte', pattern: '*', limit: 5000 })
await timed('newest file of everything', 'glob', { folder: 'Projekte', pattern: '*.dwg', sort: 'newest', limit: 10 })
const slow = timed('glob over everything beside a short question', 'glob', { folder: 'Projekte', pattern: '**/x' })
await timed('  the short question', 'list', { folder: PROJECT })
await slow
await timed('grep over a project, nothing read yet', 'grep', { folder: PROJECT, pattern: 'Stiegenhaus wird' })
await timed('grep over a project again', 'grep', { folder: PROJECT, pattern: 'Stiegenhaus wird' })
await timed('grep over a project, with lines', 'grep', { folder: PROJECT, pattern: 'tuer', output_mode: 'content' })
await timed('grep over a project, regex', 'grep', { folder: PROJECT, pattern: 'T\\d{4,}$', mode: 'regex' })
await timed('grep over everything within 25 s', 'grep', { folder: 'Projekte', pattern: 'T12345' }, 25)
for (let turn = 0; turn < 20; turn += 1) {
  const { not_read_yet: left } = (await timed('  asked again', 'grep', { folder: 'Projekte', pattern: 'T12345' }, 100)) as { not_read_yet: { count: number } }
  if (left.count === 0) break
}
await timed('grep over everything, all read', 'grep', { folder: 'Projekte', pattern: 'T12345' })
await timed('grep over everything, regex', 'grep', { folder: 'Projekte', pattern: 'T1234\\d', mode: 'regex' })
for (const name of ['Plan 24 MB Linien.pdf', 'Plan 120 MB Linien.pdf', 'Plansatz 400 MB.pdf', 'Bericht 500 Seiten.pdf', 'Scan 200 Seiten.pdf']) {
  const { files: read } = (await timed(`read ${name}`, 'read', { folder: 'Plans', paths: [name] })) as { files: { pages: number; problem?: string; text: unknown[] }[] }
  console.log(`  ${JSON.stringify(read.map(({ pages, problem, text }) => ({ pages, problem, withText: text.length })))}`)
}
await timed('read the report again', 'read', { folder: 'Plans', paths: ['Bericht 500 Seiten.pdf'] })
console.log(`texts: ${Math.round(readFileSync(path.join(data, 'texts.sqlite')).length / 1e6)} MB`)
await server.stop()
