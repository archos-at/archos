export interface ToolNames {
  readonly [pythonTool: string]: string
}

const CALLED = /`?\b([a-z][a-z0-9]*(?:_[a-z0-9]+)*)\(([^()`]*)\)`?/g
const TICKED = /`([a-z][a-z0-9]*(?:_[a-z0-9]+)*)`/g
const BARE = /\b([a-z][a-z0-9]*(?:_[a-z0-9]+)+)\b/g

export function withOperationNames(text: string, names: ToolNames): string {
  const known = (tool: string): string | undefined => (Object.hasOwn(names, tool) ? names[tool] : undefined)
  return text
    .replace(CALLED, (match, tool: string, args: string) => {
      const op = known(tool)
      if (!op) return match
      const input = args.trim()
      return input ? `\`${op}\` with input {${input}}` : `\`${op}\``
    })
    .replace(TICKED, (match, tool: string) => {
      const op = known(tool)
      return op ? `\`${op}\`` : match
    })
    .replace(BARE, (match, tool: string) => known(tool) ?? match)
}

const COUNT_LINE = /^Found (\d+) (?:relevant )?document\(s\)([^\n]*)$/m

export function withRankedOrderNote(text: string, groupedByDocument = false): string {
  if (!COUNT_LINE.test(text)) return text
  const unit = groupedByDocument ? 'documents' : 'passages'
  const limit = groupedByDocument ? '' : ' The number of hits is the platform’s configured limit.'
  return text.replace(
    COUNT_LINE,
    `Found $1 ${unit}$2\n(Ranked hits are in the search’s final order, after reranking and the per-document spread. ` +
      `Each Relevance Score is that passage’s retrieval score, so it does not fall steadily down the list.${limit})`,
  )
}

export const HIT_TEXT_BUDGET = 38_000

export const DEFAULT_EXCERPTS = 6

export const MAX_EXCERPTS = 50

const HIT_SPLIT = /(?=^--- Result \d+ ---$)/m
const OPEN_TAG = '<document_content>\n'
const CLOSE_TAG = '\n</document_content>'
const CUT_NOTE = '\n… [cut to fit the answer; read the whole passage with `passage-read` by its Citation]'

interface Hit {
  readonly meta: string
  readonly body: string
  readonly rest: string
  readonly fenced: boolean
}

function hitOf(text: string): Hit {
  const open = text.indexOf(OPEN_TAG)
  const close = open === -1 ? -1 : text.indexOf(CLOSE_TAG, open + OPEN_TAG.length)
  if (close !== -1) {
    return { meta: text.slice(0, open), body: text.slice(open + OPEN_TAG.length, close), rest: text.slice(close + CLOSE_TAG.length), fenced: true }
  }
  const blank = text.indexOf('\n\n')
  if (blank === -1) return { meta: text, body: '', rest: '', fenced: false }
  return { meta: text.slice(0, blank + 2), body: text.slice(blank + 2), rest: '', fenced: false }
}

function shown(hit: Hit, body: string): string {
  return hit.fenced ? `${hit.meta}${OPEN_TAG}${body}${CLOSE_TAG}${hit.rest}` : `${hit.meta}${body}`
}

function headerOnly(hit: Hit): string {
  return hit.fenced ? `${hit.meta.replace(/\n+$/, '')}${hit.rest}` : hit.meta
}

function cut(hit: Hit, share: number): string {
  const whole = shown(hit, hit.body)
  if (whole.length <= share) return whole
  const room = Math.max(share - (whole.length - hit.body.length) - CUT_NOTE.length, 0)
  return shown(hit, `${hit.body.slice(0, room).trimEnd()}${CUT_NOTE}`) + (hit.fenced ? '' : '\n\n')
}

export function excerptsOf(value: unknown): number {
  const asked = typeof value === 'string' && value.trim() !== '' ? Number(value) : value
  if (typeof asked !== 'number' || !Number.isInteger(asked)) return DEFAULT_EXCERPTS
  return Math.min(Math.max(asked, 0), MAX_EXCERPTS)
}

function listedNote(from: number, to: number): string {
  return (
    `(Hits ${from} to ${to} show their header only: source, page, clause and Citation. Pass \`excerpts\` ` +
    `(up to ${MAX_EXCERPTS}) for their passages in this answer, or read one with \`passage-read\` by its Citation.)\n\n`
  )
}

export function fittedHits(text: string, budget: number = HIT_TEXT_BUDGET, excerpts: number = MAX_EXCERPTS): string {
  const [head = '', ...chunks] = text.split(HIT_SPLIT)
  if (chunks.length === 0) return text
  const hits = chunks.map(hitOf)
  const listed = hits.slice(excerpts).map(headerOnly)
  const note = listed.length > 0 ? listedNote(excerpts + 1, hits.length) : ''
  const kept = hits.slice(0, excerpts)
  const fixed = head.length + note.length + listed.reduce((sum, hit) => sum + hit.length, 0)
  const whole = kept.map((hit) => shown(hit, hit.body))
  if (fixed + whole.reduce((sum, hit) => sum + hit.length, 0) <= budget) return head + whole.join('') + note + listed.join('')
  const share = kept.length === 0 ? 0 : Math.floor((budget - fixed) / kept.length) - 2
  if (share <= 0) return head + whole.join('') + note + listed.join('')
  return head + kept.map((hit) => cut(hit, share)).join('') + note + listed.join('')
}
