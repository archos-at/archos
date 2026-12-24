import { citationOf, writtenCitation } from '@/lib/text/page-citations'
import type { LeftOut } from './page-wire'
import type { TaggedNode, TaggedPart } from './tagged-tree'

export interface InlineSurroundings {
  readonly before: string
  readonly next: TaggedPart | undefined
  readonly leftOut: LeftOut[]
}

const MARKS: Readonly<Record<string, string>> = { b: '**', i: '*', s: '~~' }

export const LINE_IN_CELL = '<br>'
export const inOneCell = (text: string): string => text.trim().replace(/\\?\s*\n\s*/g, LINE_IN_CELL)
export const oneLine = (text: string): string => text.replace(/\\?\s*\n\s*/g, ' ').trim()

const WORD_AT_END = /[\p{L}\p{N}]$/u
const WORD_AT_START = /^[\p{L}\p{N}]/u
const MOVES_OUT_IN_FRONT = /^[„“"'‚‘…–-]+(?=[\p{L}\p{N}])/u
const MOVES_OUT_BEHIND = /(?<=[\p{L}\p{N}])[.,:;!?…"'“”’–-]+$/u
const PUNCTUATION_AT_START = /^[\p{P}\p{S}]/u
const PUNCTUATION_AT_END = /[\p{P}\p{S}]$/u

/** A mark with punctuation inside and a letter right outside reads as plain asterisks, so the punctuation moves out of it. */
function marked(mark: string, inner: string, { before, next }: InlineSurroundings): string {
  const words = inner.trim()
  if (words === '') return inner
  const [lead = ''] = /^\s*/.exec(inner) ?? []
  const [trail = ''] = /\s*$/.exec(inner) ?? []
  const touchesBefore = lead === '' && WORD_AT_END.test(before)
  const touchesNext = trail === '' && typeof next === 'string' && WORD_AT_START.test(next)
  const [front = ''] = (touchesBefore && MOVES_OUT_IN_FRONT.exec(words)) || []
  const [behind = ''] = (touchesNext && MOVES_OUT_BEHIND.exec(words)) || []
  const kept = words.slice(front.length, words.length - behind.length)
  if ((touchesBefore && front === '' && PUNCTUATION_AT_START.test(kept)) || (touchesNext && behind === '' && PUNCTUATION_AT_END.test(kept))) return inner
  return `${lead}${front}${mark}${kept}${mark}${behind}${trail}`
}

/** Code is taken word for word, so the ticks around it are more than any within. */
function listing(words: string): string {
  const ticks = '`'.repeat(1 + Math.max(0, ...Array.from(words.matchAll(/`+/g), ([run]) => run.length)))
  const gap = /^`|`$|^ .* $/.test(words) && words.trim() !== '' ? ' ' : ''
  return `${ticks}${gap}${words}${gap}${ticks}`
}

const isWeb = (address: string): boolean => /^https?:\/\//i.test(address)

const linkTarget = (address: string): string => address.replace(/[\s()<>\\]/g, (char) => encodeURIComponent(char).replace('(', '%28').replace(')', '%29'))

const link = (label: string, address: string): string => `[${label.replace(/(?<!\\)[[\]]/g, '\\$&')}](${linkTarget(address)})`

const hostOf = (address: string): string => {
  try {
    return new URL(address).hostname.replace(/^www\./, '')
  } catch {
    return address
  }
}

function nameIn(source: string): string {
  const [path = '', query = ''] = source.split('?', 2)
  return new URLSearchParams(query).get('name') ?? decodeURIComponent(path.slice(path.lastIndexOf('/') + 1).replace(/%(?![0-9a-f]{2})/gi, '%25'))
}

export const isFileLeftBehind = ({ tag, attributes: { source = '' } }: TaggedNode): boolean => !(tag in PLACES) && source !== '' && !isWeb(source)

export const nameOfFile = ({ attributes: { source = '' } }: TaggedNode, inner: string): string => oneLine(inner) || nameIn(source)

const PLACES: Readonly<Record<string, LeftOut['kind']>> = { page: 'page', folder: 'folder', database: 'database' }
const MENTIONED: Readonly<Record<string, LeftOut['kind']>> = { collection: 'database', view: 'database', user: 'person', agent: 'person' }

function placeOrFile(node: TaggedNode, label: string, leftOut: LeftOut[]): string {
  const { tag, attributes } = node
  const { source = '', url = '' } = attributes
  const address = isWeb(source) ? source : url
  const place = PLACES[tag]
  if (place) leftOut.push({ kind: place, name: label, source: url })
  else if (isFileLeftBehind(node)) leftOut.push({ kind: 'file', name: nameOfFile(node, label), source })
  else if (tag === 'custom-block') leftOut.push({ kind: 'embed', name: label, source: url })
  if (isWeb(address)) return link(label || hostOf(address), address)
  return label || nameIn(source)
}

function mention({ attributes: { url = '' } }: TaggedNode, label: string, leftOut: LeftOut[]): string {
  if (label === '' && url !== '') leftOut.push({ kind: MENTIONED[url.split(':', 1)[0] ?? ''] ?? 'page', name: '', source: url })
  return isWeb(url) ? link(label || hostOf(url), url) : label
}

function dateWords({ attributes: { start = '', end = '', 'start-time': from = '', 'end-time': to = '' } }: TaggedNode): string {
  const day = [start, from].filter(Boolean).join(' ')
  const until = [end === start ? '' : end, to].filter(Boolean).join(' ')
  return until === '' ? day : `${day} – ${until}`
}

const IN_A_TABLE_ROW = /(?:^|\n)[ \t]*\|[^\n]*$/

function lineBreak({ before, next }: InlineSurroundings): string {
  if (IN_A_TABLE_ROW.test(before)) return LINE_IN_CELL
  const endsTheBlock = next === undefined || (typeof next === 'string' && /^[ \t]*(?:\n|$)/.test(next))
  return endsTheBlock ? '' : '\\\n'
}

function cited({ attributes: { url = '' } }: TaggedNode, before: string): string {
  const citation = citationOf(hostOf(url), { url })
  return citation ? `${/[:\\]$/.test(before) ? ' ' : ''}${writtenCitation(citation)}` : link(hostOf(url), url)
}

export function writeInline(node: TaggedNode, inner: string, around: InlineSurroundings): string {
  const { leftOut } = around
  const mark = MARKS[node.tag]
  if (mark) return marked(mark, inner, around)
  switch (node.tag) {
    case 'br':
      return lineBreak(around)
    case 'code':
      return listing(inner)
    case 'date':
      return dateWords(node)
    case 'mention':
      return mention(node, oneLine(inner), leftOut)
    case 'link-preview':
      return link(oneLine(inner) || hostOf(node.attributes.url ?? ''), node.attributes.url ?? '')
    case 'citation':
      return cited(node, around.before)
    case 'u':
    case 'span':
      return inner
    default:
      return placeOrFile(node, oneLine(inner), leftOut)
  }
}
