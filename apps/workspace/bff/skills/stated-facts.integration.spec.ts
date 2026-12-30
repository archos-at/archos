/**
 * @vitest-environment node
 *
 * A skill is text no compiler reads, so a limit it repeats goes stale unseen: one gave six looks
 * a turn while the code allowed twelve. A limit in figures stands in a skill only when it is built
 * from the code below; any other belongs in the operation, its refusal or its result.
 */
// @disk-inputs: ../code-runner/libraries.json, ../code-runner/src/limits.js
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { MAX_SKETCH_ELEMENTS, MAX_SKETCH_SOURCE_BYTES, SKETCH_ELEMENT_TYPES } from '@/lib/diagrams/sketch-fence'
import { LIMITS } from '../../../code-runner/src/limits.js'

const url = process.env.TEST_DATABASE_URL

interface Shipped { readonly name: string; readonly version: string; readonly import?: string }
const shipped = JSON.parse(readFileSync('../code-runner/libraries.json', 'utf8')) as { libraries: Shipped[]; typst: { packages: Shipped[] } }

const RUN_SECONDS = LIMITS.defaultTimeoutMs / 1000
const LONGEST_RUN_SECONDS = LIMITS.maxTimeoutMs / 1000

const FROM_THE_CODE: Readonly<Record<string, readonly string[]>> = {
  'excalidraw-sketch/SKILL.md': [`At most ${MAX_SKETCH_ELEMENTS} elements and ${MAX_SKETCH_SOURCE_BYTES / 1024} KB`],
  'making-files/SKILL.md': [`stops after ${RUN_SECONDS} seconds (${LONGEST_RUN_SECONDS} when it can call the agent's tools)`],
}

const oneLine = (text: string): string => text.replace(/\s+/g, ' ')

const LIMIT = /\b(?:at most|up to|no more than|not more than|maximum of|limit of) \**\d[\d.,]*(?: \w+)?|(?<![\d.,])\d[\d.,]* ?(?:KB|MB|GB|KiB|MiB|GiB|seconds)\b/gi
const LIBRARY_NAMES = [...shipped.libraries.map((library) => library.import ?? library.name), 'typst'].map((name) => name.replaceAll('.', '\\.')).join('|')
const VERSIONED_LIBRARY = new RegExp(`(?<![\\w-])(?:${LIBRARY_NAMES})\`? \\d+\\.\\d+`, 'g')

export function limitsStated(text: string, fromTheCode: readonly string[] = []): string[] {
  const rest = fromTheCode.reduce((left, phrase) => left.replace(phrase, ''), oneLine(text))
  return [...rest.matchAll(LIMIT), ...rest.matchAll(VERSIONED_LIBRARY)].map(([stated]) => stated)
}

const TYPST_IMPORT = /@preview\/([a-z-]+:\d+\.\d+\.\d+)/g
const typstImports = (text: string): string[] => [...text.matchAll(TYPST_IMPORT)].flatMap(([, named]) => named ?? [])

const rowsUnder = (text: string, head: string): string[] => {
  const lines = text.slice(text.indexOf(head)).split('\n')
  return lines.slice(2, lines.findIndex((line) => !line.startsWith('|')))
}
const namedIn = (rows: readonly string[]): string[] =>
  rows.flatMap((row) => [...(row.split('|')[1] ?? '').matchAll(/`([^`]+)`/g)].flatMap(([, name]) => name ?? []))

describe('the limits a skill may state', () => {
  it('fails a limit or a version in figures, and lets advice in words stand', () => {
    expect(limitsStated('A run makes at\nmost 50 calls in 180 seconds.')).toEqual(['at most 50 calls', '180 seconds'])
    expect(limitsStated('Returns 8 MiB of `value`. | `docx` 9.15 | What breaks it (pptxgenjs 4.0)')).toHaveLength(3)
    expect(limitsStated('Write at most three sentences; labels at least 160 × 80; margins of 0.5 in; `fixed` (sure 0.8).')).toEqual([])
  })

  it('lets a limit stand that is built from the code, and only that one', () => {
    expect(limitsStated('At most 150 elements, at most 9 frames.', ['At most 150 elements'])).toEqual(['at most 9 frames'])
  })
})

describe.skipIf(!url)('the facts the platform skills state, against live Postgres', () => {
  const texts = new Map<string, string>()

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    const { withPlatformAccess } = await import('@/lib/db/tenant-context')
    const { getDb } = await import('@/lib/db')
    const { platformSkillFiles, platformSkills } = await import('@/lib/db/schema/platform-skills')
    const { eq } = await import('drizzle-orm')
    const rows = await withPlatformAccess('stated facts integration spec', () =>
      getDb()
        .select({ skill: platformSkills.name, path: platformSkillFiles.path, content: platformSkillFiles.content })
        .from(platformSkillFiles)
        .innerJoin(platformSkills, eq(platformSkills.id, platformSkillFiles.skillId))
        .where(eq(platformSkillFiles.isText, true)),
    )
    for (const { skill, path, content } of rows) if (path.endsWith('.md')) texts.set(`${skill}/${path}`, Buffer.from(content).toString('utf8'))
  })

  afterAll(async () => {
    const { closeDb } = await import('@/lib/db')
    await closeDb()
    vi.unstubAllEnvs()
  })

  it('hold no limit in figures that the code does not give', () => {
    expect(texts.size).toBeGreaterThan(0)
    expect([...texts].flatMap(([file, text]) => limitsStated(text, FROM_THE_CODE[file]).map((stated) => `${file}: ${stated}`))).toEqual([])
    for (const [file, phrases] of Object.entries(FROM_THE_CODE)) for (const phrase of phrases) expect(oneLine(texts.get(file) ?? '')).toContain(phrase)
  })

  it('name the libraries a run can import, all of them and no other', () => {
    const importable = shipped.libraries.map((library) => library.import ?? library.name)
    expect(namedIn(rowsUnder(texts.get('making-files/SKILL.md') ?? '', '| Import | For |')).sort()).toEqual([...importable, 'typst'].sort())
  })

  it('import only the Typst packages the compiler ships', () => {
    const packages = new Set(shipped.typst.packages.map(({ name, version }) => `${name}:${version}`))
    const imported = [...texts.values()].flatMap(typstImports)
    expect(imported.length).toBeGreaterThan(0)
    expect(imported.filter((named) => !packages.has(named))).toEqual([])
  })

  it('list the shapes a sketch is drawn from, all of them and no other', () => {
    expect(namedIn(rowsUnder(texts.get('excalidraw-sketch/SKILL.md') ?? '', '| type | write |')).sort()).toEqual([...SKETCH_ELEMENT_TYPES].sort())
  })
})
