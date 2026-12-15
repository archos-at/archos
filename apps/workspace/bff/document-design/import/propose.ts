import { contrast, lift, mix, TEXT_CONTRAST, GRAPHIC_CONTRAST } from '@/shared/document-design/compiler/color.mjs'
import { COLOR_SLOTS, FACE_SLOTS, PRINT_SIZES, SLIDE_SIZES } from '@/shared/document-design/compiler/slots.mjs'
import type { DesignJson } from '../compile'
import type { FoundFile, NamedFace, Reading, Said } from './reading'

export interface SlotSource {
  readonly slot: string
  readonly value: unknown
  /** Where the office's files say it; null: they do not, and the brand default's value stands. */
  readonly source: string | null
  /** The office's own colour, where it fell short of the contrast a slot needs and `value` was lifted. */
  readonly original?: string
}

export interface ProposedFace {
  readonly slot: NamedFace['slot']
  readonly family: string
  readonly source: string
  readonly files: string[]
}

export interface Proposal {
  readonly design: DesignJson
  readonly readme: string
  readonly sources: SlotSource[]
  readonly lifted: { slot: string; from: string; to: string }[]
  readonly faces: ProposedFace[]
  readonly files: FoundFile[]
  readonly notes: string[]
}

type Color = { value: string; usage: string }
type Colors = Record<string, Color> & { series: Color[] }

const TEXT_SLOTS = ['ink', 'text', 'muted', 'faint'] as const
const GROUNDS = ['paper', 'band'] as const
const GRAPHIC_SLOTS = ['accent'] as const
const BLACK = '#000000'
const WHITE = '#ffffff'

function merged(readings: readonly Reading[]): Map<string, Said<unknown>> {
  const slots = new Map<string, Said<unknown>>()
  const ordered = [...readings.filter((r) => r.kind === 'office'), ...readings.filter((r) => r.kind === 'pdf')]
  for (const reading of ordered) for (const [slot, said] of reading.slots) if (!slots.has(slot)) slots.set(slot, said)
  const first = ordered[0]?.file
  const stem = first?.replace(/\.[^.]+$/, '').trim().slice(0, 120)
  if (!slots.has('name') && first && stem) slots.set('name', { value: stem, source: `${first} › its file name` })
  return slots
}

function setPath(target: Record<string, unknown>, path: string, value: unknown): void {
  const keys = path.split('.')
  let at = target
  for (const key of keys.slice(0, -1)) at = at[key] as Record<string, unknown>
  at[keys.at(-1) as string] = value
}

function reaches(color: string, grounds: readonly string[], minimum: number): boolean {
  return grounds.every((ground) => contrast(color, ground) >= minimum)
}

function lifted(color: string, toward: string, grounds: readonly string[], minimum: number): string {
  let value = color
  for (let round = 0; round < grounds.length + 1 && !reaches(value, grounds, minimum); round += 1) {
    for (const ground of grounds) value = lift(value, { ink: toward, paper: ground, minimum })
  }
  return reaches(value, grounds, minimum) ? value : toward
}

function liftColors(colors: Colors, record: (slot: string, from: string, to: string) => void): void {
  const grounds = GROUNDS.map((ground) => colors[ground].value)
  const paper = colors.paper.value
  const extreme = contrast(BLACK, paper) >= contrast(WHITE, paper) ? BLACK : WHITE
  const set = (slot: string, color: Color, to: string) => {
    if (to !== color.value) record(slot, color.value, to)
    color.value = to
  }
  set('ink', colors.ink, lifted(colors.ink.value, extreme, grounds, TEXT_CONTRAST))
  for (const slot of TEXT_SLOTS.slice(1)) set(slot, colors[slot], lifted(colors[slot].value, colors.ink.value, grounds, TEXT_CONTRAST))
  for (const slot of GRAPHIC_SLOTS) set(slot, colors[slot], lifted(colors[slot].value, colors.ink.value, [paper], GRAPHIC_CONTRAST))
  colors.series.forEach((color, index) => set(`series.${index}`, color, lifted(color.value, colors.ink.value, [paper], GRAPHIC_CONTRAST)))
}

const SOFT_SHARES = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0]

function accentMixedOntoPaper(colors: Colors): string {
  const { paper, text, accent } = { paper: colors.paper.value, text: colors.text.value, accent: colors.accent.value }
  const fits = (ground: string) => contrast(text, ground) >= TEXT_CONTRAST && contrast(accent, ground) >= GRAPHIC_CONTRAST
  return SOFT_SHARES.map((share) => mix(paper, accent, share / 100)).find(fits) ?? paper
}

function leaves(design: DesignJson): string[] {
  return [
    'name',
    ...COLOR_SLOTS.map((slot: string) => `color.${slot}`),
    ...((design.color as Colors).series ?? []).map((_, index) => `color.series.${index}`),
    ...FACE_SLOTS.map((slot: string) => `type.${slot}`),
    ...PRINT_SIZES.flatMap((size: string) => [`type.print.${size}.size`, `type.print.${size}.leading`]),
    ...SLIDE_SIZES.map((size: string) => `type.slide.${size}`),
    'page.size',
    'page.margin.top',
    'page.margin.side',
    'page.margin.bottom',
    'assets.logo',
    'assets.letterhead',
    'templates.docx',
    'templates.pptx',
    'templates.xlsx',
  ]
}

function valueAt(design: DesignJson, path: string): unknown {
  const value = path.split('.').reduce<unknown>((at, key) => (at as Record<string, unknown> | undefined)?.[key], design)
  if (path.startsWith('color.')) return (value as Color).value
  if (path.startsWith('type.') && FACE_SLOTS.includes(path.slice(5))) return (value as { family: string }).family
  return value
}

function sourceOf(slot: string, said: Map<string, Said<unknown>>): string | null {
  const series = /^color\.series\.(\d+)$/.exec(slot)
  if (series) return said.get('color.series')?.source ?? null
  if (slot.startsWith('type.') && FACE_SLOTS.includes(slot.slice(5))) return null
  return said.get(slot)?.source ?? null
}

function uniqueFiles(readings: readonly Reading[]): FoundFile[] {
  const byPath = new Map<string, FoundFile>()
  const loose: FoundFile[] = []
  for (const file of readings.flatMap((reading) => reading.files)) {
    if (file.path === null) loose.push(file)
    else if (!byPath.has(file.path)) byPath.set(file.path, file)
  }
  return [...byPath.values(), ...loose]
}

function proposedFaces(readings: readonly Reading[], files: readonly FoundFile[]): ProposedFace[] {
  const faces: ProposedFace[] = []
  for (const face of readings.flatMap((reading) => reading.faces)) {
    if (faces.some((held) => held.slot === face.slot)) continue
    const own = files.filter((file) => file.kind === 'font' && file.family?.toLowerCase() === face.family.toLowerCase())
    faces.push({ ...face, files: own.map((file) => file.path as string) })
  }
  return faces
}

function readmeOf(base: string, readings: readonly Reading[], faces: readonly ProposedFace[], design: DesignJson): string {
  const names = readings.map((reading) => reading.file).join(', ')
  const stand = (design.type as Record<string, { family: string }>).heading.family
  const lines = [
    '## Where this look comes from',
    '',
    `Read from the office's own files: ${names}. What they do not set is the brand default's.`,
    ...faces.map(
      (face) =>
        `The office sets its ${face.slot === 'heading' ? 'titles and headings' : 'running text'} in ${face.family}; until its files are under \`fonts/\` and \`type.${face.slot}\` names them, ${stand} stands in.`,
    ),
    '',
  ]
  const at = base.indexOf('\n## ')
  return at === -1 ? `${base.trimEnd()}\n\n${lines.join('\n')}` : `${base.slice(0, at + 1)}${lines.join('\n')}\n${base.slice(at + 1)}`
}

/** The brand default's design with what the office's files say, every colour lifted to the contrast its slot needs. */
export function propose(base: { design: DesignJson; readme: string }, readings: readonly Reading[]): Proposal {
  const design = structuredClone(base.design) as DesignJson & { color: Colors }
  const said = merged(readings)
  for (const [slot, { value }] of said) {
    if (slot === 'color.series') {
      design.color.series = (value as string[]).slice(0, 5).map((color, index) => ({ value: color, usage: `Series ${index + 1}.` }))
    } else if (slot.startsWith('color.')) {
      design.color[slot.slice(6)].value = value as string
    } else {
      setPath(design, slot, value)
    }
  }
  const lifts: Proposal['lifted'] = []
  liftColors(design.color, (slot, from, to) => lifts.push({ slot: `color.${slot}`, from, to }))
  const accent = said.get('color.accent')
  if (accent && !said.has('color.accentSoft')) {
    design.color.accentSoft.value = accentMixedOntoPaper(design.color)
    said.set('color.accentSoft', { value: design.color.accentSoft.value, source: `${accent.source}, mixed onto paper` })
  }
  const sources = leaves(design).map((slot): SlotSource => {
    const original = lifts.find((lift) => lift.slot === slot)?.from
    return { slot, value: valueAt(design, slot), source: sourceOf(slot, said), ...(original ? { original } : {}) }
  })
  const files = uniqueFiles(readings)
  const faces = proposedFaces(readings, files)
  return {
    design,
    readme: readmeOf(base.readme, readings, faces, design),
    sources,
    lifted: lifts,
    faces,
    files,
    notes: readings.flatMap((reading) => reading.notes),
  }
}
