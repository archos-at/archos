import { stripDirectives } from '@/lib/text/answer-directives'
import { marked, type Token, type Tokens } from 'marked'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import type { Translator } from '@/i18n/translate'
import type { DocBlock, DocRun, HeadingLevel } from './blocks'
import { DIAGRAM_SOURCE_KINDS } from '@/lib/diagrams/diagram-sources'
import { REFUSED_SKETCH_FENCE_LANGUAGE } from '@/lib/diagrams/sketch-fence'

type InlineHost = { tokens?: Token[]; text?: string; raw?: string }

const ENTITY = /&(?:#\d{1,7}|#x[\da-f]{1,6}|[a-z][\da-z]{1,30});/gi
const entityReader = unified().use(remarkParse)

const withoutEntities = (text: string): string =>
  text.replace(ENTITY, (entity) => {
    const [read] = entityReader.parse(entity).children
    return read?.type === 'paragraph' && read.children[0]?.type === 'text' ? read.children[0].value : entity
  })

const BREAK_TAG = /^<br\s*\/?>$/i
const SCRIPT_TAG = /^<(\/?)(sup|sub)\s*>$/i
const SCRIPTS = { sup: '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻', sub: '₀₁₂₃₄₅₆₇₈₉₊₋' } as const
type Script = keyof typeof SCRIPTS

const inScript = (text: string, script: Script | null): string =>
  script && /^[+-]?\d+$/.test(text) ? text.replace(/[\d+-]/g, (character) => SCRIPTS[script]['0123456789+-'.indexOf(character)]) : text

const plainText = (runs: readonly DocRun[]): string => runs.map((run) => run.text).join('')

const runsFrom = (tokens: Token[] | undefined, inherited: Partial<DocRun> = {}): DocRun[] => {
  if (!tokens) return []
  const runs: DocRun[] = []
  let script: Script | null = null
  for (const token of tokens) {
    switch (token.type) {
      case 'strong':
        runs.push(...runsFrom((token as Tokens.Strong).tokens, { ...inherited, bold: true }))
        break
      case 'em':
        runs.push(...runsFrom((token as Tokens.Em).tokens, { ...inherited, italic: true }))
        break
      case 'del':
        runs.push(...runsFrom((token as Tokens.Del).tokens, inherited))
        break
      case 'codespan':
        runs.push({ ...inherited, text: (token as Tokens.Codespan).text, mono: true })
        break
      case 'link': {
        const link = token as Tokens.Link
        const label = plainText(runsFrom(link.tokens)).trim() || link.href
        const suffix = link.href && link.href !== label ? ` (${link.href})` : ''
        runs.push({ ...inherited, text: `${label}${suffix}` })
        break
      }
      case 'br':
        runs.push({ ...inherited, text: '\n' })
        break
      case 'image':
        runs.push({ ...inherited, text: (token as Tokens.Image).text || '', italic: true })
        break
      case 'html': {
        const tag = (token as Tokens.Tag).raw.trim()
        const [, closes, name] = SCRIPT_TAG.exec(tag) ?? []
        if (name) script = closes ? null : (name.toLowerCase() as Script)
        else runs.push({ ...inherited, text: BREAK_TAG.test(tag) ? '\n' : tag })
        break
      }
      default: {
        const text = (token as InlineHost).text ?? (token as InlineHost).raw ?? ''
        if (text) runs.push({ ...inherited, text: inScript(token.type === 'text' ? withoutEntities(text) : text, script) })
      }
    }
  }
  return runs
}

const cellRuns = (cell: unknown): DocRun[] => {
  if (typeof cell === 'string') return [{ text: cell }]
  if (cell && typeof cell === 'object') {
    const host = cell as InlineHost
    const runs = runsFrom(host.tokens)
    if (runs.length > 0) return runs
    return [{ text: host.text ?? host.raw ?? '' }]
  }
  return [{ text: '' }]
}

const pointRuns = (item: Tokens.ListItem): DocRun[] => {
  const runs: DocRun[] = []
  let endsLine = false
  for (const child of item.tokens ?? []) {
    if (child.type === 'list' || child.type === 'space') continue
    if (endsLine) runs.push({ text: '\n' })
    const isProse = child.type === 'text' || child.type === 'paragraph'
    runs.push(...runsFrom(isProse ? ((child as InlineHost).tokens ?? []) : [child]))
    endsLine = child.type !== 'checkbox'
  }
  return runs
}

const listBlock = (token: Tokens.List): DocBlock => {
  const items: DocRun[][] = []
  const levels: number[] = []
  const add = (list: Tokens.List, level: number): void =>
    list.items.forEach((item, index) => {
      const runs = pointRuns(item)
      items.push(list.ordered ? [{ text: `${(list.start || 1) + index}. ` }, ...runs] : runs)
      levels.push(level)
      for (const child of item.tokens ?? []) if (child.type === 'list') add(child as Tokens.List, level + 1)
    })
  add(token, 0)
  return levels.some((level) => level > 0) ? { kind: 'bullets', items, levels } : { kind: 'bullets', items }
}

const blockFrom = (token: Token, t: Translator, options: MarkdownToBlocksOptions): DocBlock[] => {
  switch (token.type) {
    case 'space':
      return []
    case 'heading': {
      const heading = token as Tokens.Heading
      const prose = Math.min(3, Math.max(1, heading.depth + 1))
      return [{ kind: 'heading', level: Math.max(options.headingFloor ?? 1, prose) as HeadingLevel, text: plainText(runsFrom(heading.tokens)).replace(/\s*\n\s*/g, ' ') }]
    }
    case 'paragraph':
      return [{ kind: 'paragraph', runs: runsFrom((token as Tokens.Paragraph).tokens) }]
    case 'text': {
      const runs = runsFrom((token as InlineHost).tokens)
      return [{ kind: 'paragraph', runs: runs.length > 0 ? runs : [{ text: (token as InlineHost).text ?? '' }] }]
    }
    case 'list':
      return [listBlock(token as Tokens.List)]
    case 'blockquote':
      return (token as Tokens.Blockquote).tokens.flatMap((child) => blockFrom(child, t, options)).map((block) =>
        block.kind === 'paragraph' ? { ...block, style: 'quote' as const } : block
      )
    case 'code': {
      const code = token as Tokens.Code
      if (isDiagramFence(code.lang)) return diagramBlocks(code.lang, code.text, t, options.diagramPlaceholder)
      return [{ kind: 'paragraph', runs: [{ text: code.text, mono: true }] }]
    }
    case 'table': {
      const table = token as Tokens.Table
      return [
        {
          kind: 'table',
          head: table.header.map((cell) => plainText(cellRuns(cell))),
          rows: table.rows.map((row) => row.map(cellRuns)),
        },
      ]
    }
    case 'hr':
      return [{ kind: 'rule' }]
    case 'html': {
      const runs = runsFrom([token])
      return plainText(runs).trim() ? [{ kind: 'paragraph', runs }] : []
    }
    default: {
      const raw = ((token as InlineHost).text ?? (token as InlineHost).raw ?? '').trim()
      return raw ? [{ kind: 'paragraph', runs: [{ text: raw }] }] : []
    }
  }
}


const isDiagramFence = (lang: string | undefined): boolean =>
  typeof lang === 'string' &&
  ((DIAGRAM_SOURCE_KINDS as readonly string[]).includes(lang.trim().toLowerCase()) ||
    lang.trim().toLowerCase() === REFUSED_SKETCH_FENCE_LANGUAGE)

const isSketchFence = (lang: string | undefined): boolean =>
  /^excalidraw(?:-refused)?$/.test((lang ?? '').trim().toLowerCase())

const diagramLabel = (lang: string | undefined, t: Translator): string =>
  isSketchFence(lang) ? t('sketchPlaceholder') : t('diagramSource', { language: (lang ?? '').trim().toLowerCase() })

const diagramBlocks = (lang: string | undefined, source: string, t: Translator, placeholder?: string): DocBlock[] => {
  if (placeholder) return [{ kind: 'paragraph', runs: [{ text: placeholder, italic: true }], style: 'meta' }]
  const label: DocBlock = { kind: 'paragraph', runs: [{ text: diagramLabel(lang, t), italic: true }], style: 'meta' }
  return source && !isSketchFence(lang) ? [label, { kind: 'paragraph', runs: [{ text: source, mono: true }] }] : [label]
}

export interface MarkdownToBlocksOptions {
  diagramPlaceholder?: string
  headingFloor?: HeadingLevel
}

export function markdownToBlocks(
  markdown: string,
  t: Translator,
  options: MarkdownToBlocksOptions = {}
): DocBlock[] {
  if (!markdown.trim()) return []
  return marked.lexer(stripDirectives(markdown)).flatMap((token) => blockFrom(token, t, options))
}
