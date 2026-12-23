import 'server-only'
import { HOUSE_LANGUAGE, LANGUAGE, LANGUAGE_AXES, rulesFor } from '@/shared/document-design/compiler/language.mjs'
import { DESIGN_FILE, README_FILE, type DesignJson, type DesignSource } from './compile'
import { platformDesignSystem } from './resolve'

const NAMED = '\u0001'
const WORDS = '\u0002'
const FENCE = /^\s*(```|~~~)/
const HEADING = /^(#{1,6})\s+/

function blocksOf(markdown: string): string[] {
  const blocks: string[][] = []
  let open = false
  let fenced = false
  for (const line of markdown.split('\n')) {
    const starts = !fenced && (HEADING.test(line) || /^\s*(?:[-*+]|\d+\.)\s/.test(line) || FENCE.test(line))
    if (FENCE.test(line)) fenced = !fenced
    if (!fenced && line.trim() === '') {
      open = false
      continue
    }
    if (starts || !open) blocks.push([line])
    else blocks.at(-1)?.push(line)
    open = !HEADING.test(line)
  }
  return blocks.map((lines) => lines.join('\n'))
}

const said = (block: string): string => block.replace(HEADING, '# ').replace(/\s+/g, ' ').trim()
const levelOf = (block: string): number => HEADING.exec(block)?.[1].length ?? 0

/** Everything the platform itself puts into a README: its own rulebook, and the rules it composes for any choice. */
async function platformText(): Promise<(block: string) => boolean> {
  const house = await platformDesignSystem()
  const text = (path: string) => Buffer.from(house.files.get(path) ?? new Uint8Array()).toString('utf8')
  const design = JSON.parse(text(DESIGN_FILE)) as DesignJson
  const most = Math.max(...LANGUAGE_AXES.map((axis) => LANGUAGE[axis].length))
  const composed = Array.from({ length: most }, (_, at) => {
    const language = Object.fromEntries(LANGUAGE_AXES.map((axis) => [axis, LANGUAGE[axis][at % LANGUAGE[axis].length]]))
    const files = { assets: { logo: NAMED }, templates: { docx: NAMED } }
    return rulesFor({ ...design, ...files, name: NAMED, language }, WORDS)
  })
  const known = new Set([text(README_FILE), ...composed].flatMap(blocksOf).map(said))
  const named = [...known].filter((block) => block.includes(NAMED)).map((block) => block.split(NAMED))
  return (block) => {
    const words = said(block)
    return known.has(words) || named.some(([before, after]) => words.length > before.length + after.length && words.startsWith(before) && words.endsWith(after))
  }
}

/** What an office wrote itself, without the rules it only inherited from the platform or read back composed. */
export async function ownWords(readme: string): Promise<string> {
  const holds = await platformText()
  const blocks = blocksOf(readme)
  const inherited = blocks.map(holds)
  if (!inherited.includes(true)) return readme
  const written = (from: number, to: number): boolean => blocks.slice(from, to).some((block, at) => levelOf(block) === 0 && !inherited[from + at])
  const nextHeading = (after: number, upTo: number): number => {
    const at = blocks.findIndex((block, index) => index > after && levelOf(block) > 0 && levelOf(block) <= upTo)
    return at === -1 ? blocks.length : at
  }
  const kept = (at: number): boolean => {
    const level = levelOf(blocks[at])
    if (level === 0) return !inherited[at]
    const end = nextHeading(at, inherited[at] ? 6 : level)
    return written(at + 1, end) || (!inherited[at] && end === at + 1)
  }
  return blocks
    .filter((_, at) => kept(at))
    .map((block, at, all) => (at === 0 ? '' : /^\s*[-*+]\s/.test(block) && /^\s*[-*+]\s/.test(all[at - 1]) ? '\n' : '\n\n') + block)
    .join('')
}

/** A look an office makes its own states its design language; it starts from the house's choices, never from the house's words. */
export async function ownLook(source: DesignSource): Promise<DesignSource> {
  return {
    ...source,
    design: 'language' in source.design ? source.design : { ...source.design, language: { ...HOUSE_LANGUAGE } },
    readme: await ownWords(source.readme),
  }
}
