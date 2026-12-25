import { calloutHead, calloutOpening } from '@/lib/pages/callout-tone'
import { stretchesOf } from '@/lib/text/code-fence'
import { TOGGLE_DIRECTIVE } from '@/lib/text/page-directives'

export const SUMMARY_MARK = '\uE000'

const CODE_OR_BLOCK_TAG = /(`+)(?!`).*?(?<!`)\1(?!`)|(<\/?(?:aside|details|summary)\b[^<>]*>)/gi
const TAG_NAME = /^<(\/?)(aside|details|summary)\b/i

interface Holder {
  readonly tag: 'aside' | 'details' | 'page'
  readonly indent: string
  readonly summary: string[]
  readonly body: (string | Holder)[]
}

function piecesOf(line: string): string[] {
  const pieces: string[] = []
  let from = 0
  for (const match of line.matchAll(CODE_OR_BLOCK_TAG)) {
    if (match[2] === undefined) continue
    pieces.push(line.slice(from, match.index), match[2])
    from = match.index + match[2].length
  }
  return [...pieces, line.slice(from)]
}

const holder = (tag: Holder['tag'], indent: string): Holder => ({ tag, indent, summary: [], body: [] })

function heldIn(source: string): Holder {
  const page = holder('page', '')
  const open = [page]
  let inSummary = false
  const inside = (): Holder => open[open.length - 1] as Holder
  const add = (text: string) => (inSummary ? inside().summary : inside().body).push(text)

  const take = (piece: string, indent: string) => {
    const [, closes, name] = TAG_NAME.exec(piece) ?? []
    if (name === undefined) return void add(piece)
    const tag = name.toLowerCase()
    if (tag === 'summary') {
      inSummary = closes === '' && inside().tag === 'details'
      return
    }
    if (closes === '') {
      const held = holder(tag as 'aside' | 'details', indent)
      inside().body.push(held)
      open.push(held)
      return
    }
    inSummary = false
    const at = open.findLastIndex((held) => held.tag === tag)
    if (at > 0) open.length = at
  }

  for (const { code, text } of stretchesOf(source)) {
    if (code) {
      add(text)
      continue
    }
    for (const line of text.split('\n')) {
      const indent = /^[ \t]*/.exec(line)?.[0] ?? ''
      const pieces = piecesOf(line)
      if (pieces.length === 1) add(line)
      else pieces.filter((piece) => piece.trim() !== '').forEach((piece) => take(TAG_NAME.test(piece) ? piece : indent + piece.trim(), indent))
    }
  }
  return page
}

const depthOf = ({ body }: Holder): number => 1 + Math.max(0, ...body.map((part) => (typeof part === 'string' ? 0 : depthOf(part))))

const written = (body: Holder['body']): string => body.map((part) => (typeof part === 'string' ? part : directive(part))).join('\n')

function directive(held: Holder): string {
  const { tag, indent } = held
  const fence = ':'.repeat(2 + depthOf(held))
  const body = written(held.body)
  const lines = (opening: string, text: string): string => ['', `${indent}${fence}${opening}`, text, `${indent}${fence}`, ''].join('\n')
  if (tag === 'aside') {
    const head = calloutHead(body)
    return lines(calloutOpening(head), head.rest.trim() === '' ? '' : `${indent}${head.rest.trimStart()}`)
  }
  const summary = held.summary.map((line) => line.trim()).join(' ').trim()
  return lines(TOGGLE_DIRECTIVE, `${indent}${SUMMARY_MARK} ${summary}\n\n${body}`)
}

export const withDirectives = (source: string): string => written(heldIn(source).body)
