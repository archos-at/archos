export interface ValueRoute {
  readonly argument: RegExp
  readonly value: string
  readonly as: string
}

export interface ValueName {
  readonly operation: string
  readonly discriminator: string
  readonly value: string
  readonly positional: string
  readonly routes?: readonly ValueRoute[]
}

export interface ToolNames {
  readonly [pythonTool: string]: string | ValueName
}

const browsing = (value: string, positional: string, routes?: readonly ValueRoute[]): ValueName =>
  ({ operation: 'files-browse', discriminator: 'how', value, positional, ...(routes ? { routes } : {}) })

const LISTING_ROUTES: readonly ValueRoute[] = [
  { argument: /\bview\s*[=:]\s*["']?tree["']?/, value: 'tree', as: '' },
  { argument: /\brevisions_of(?=\s*[=:])/, value: 'revisions', as: 'path' },
  { argument: /\bfolder(?=\s*[=:])/, value: 'list', as: 'path' },
]

export const FILES_BROWSE_NAMES: ToolNames = {
  ls: browsing('list', 'path'),
  list_files: browsing('list', 'path', LISTING_ROUTES),
  glob: browsing('glob', 'pattern'),
  grep: browsing('grep', 'pattern'),
  read_file: browsing('read', 'path'),
}

const CALLED = /`?\b([a-z][a-z0-9]*(?:_[a-z0-9]+)*)\(([^()`]*)\)`?/g
const TICKED = /`([a-z][a-z0-9]*(?:_[a-z0-9]+)*)`/g
const BARE = /\b([a-z][a-z0-9]*(?:_[a-z0-9]+)+)\b/g
const NAMED_ARGUMENT = /^\s*[a-z_]+\s*[=:]/

function picked(name: ValueName, value = name.value): string {
  return `${name.discriminator}: "${value}"`
}

function routed(name: ValueName, args: string): { value: string; args: string } {
  let value = name.value
  let rest = args
  for (const route of name.routes ?? []) {
    if (!route.argument.test(rest)) continue
    if (route.value !== name.value) value = route.value
    rest = rest.replace(route.argument, route.as).replace(/,\s*,/g, ',').replace(/^\s*,\s*|\s*,\s*$/g, '')
  }
  return { value, args: rest }
}

function calledInput(name: string | ValueName, args: string): string {
  if (typeof name === 'string') return args
  const chosen = routed(name, args)
  const given = chosen.args && !NAMED_ARGUMENT.test(chosen.args) ? `${name.positional}: ${chosen.args}` : chosen.args
  return [picked(name, chosen.value), ...(given ? [given] : [])].join(', ')
}

function called(name: string | ValueName, args: string): string {
  const op = typeof name === 'string' ? name : name.operation
  const input = calledInput(name, args.trim())
  return input ? `\`${op}\` with input {${input}}` : `\`${op}\``
}

function ticked(name: string | ValueName): string {
  return typeof name === 'string' ? `\`${name}\`` : `\`${name.operation}\` (\`${picked(name)}\`)`
}

export function withOperationNames(text: string, names: ToolNames): string {
  const known = (tool: string): string | ValueName | undefined => (Object.hasOwn(names, tool) ? names[tool] : undefined)
  return text
    .replace(CALLED, (match, tool: string, args: string) => {
      const name = known(tool)
      return name ? called(name, args) : match
    })
    .replace(TICKED, (match, tool: string) => {
      const name = known(tool)
      return name ? ticked(name) : match
    })
    .replace(BARE, (match, tool: string) => {
      const name = known(tool)
      return name === undefined ? match : typeof name === 'string' ? name : ticked(name)
    })
}

export const HIT_TEXT_BUDGET = 38_000

export const DEFAULT_EXCERPTS = 6

export const MAX_EXCERPTS = 50

const PASSAGE_HEADING = /^### \[\d+\] (?:.+ · )?`.+`$/
const DOCUMENT_HEADING = /^## /
const OPEN_LINE = '<document_content>'
const CLOSE_LINE = '</document_content>'
const CUT_NOTE = '… [cut to fit the answer; read the whole passage with `passage-read` by the citation in its heading]'

interface Hit {
  readonly heading: string
  readonly body: string
  readonly after: string
}

function hitsOf(text: string): { head: string; hits: Hit[] } {
  const lines = text.split('\n')
  const starts: { at: number; open: number; close: number }[] = []
  let documentAt: number | null = null
  let open = -1
  lines.forEach((line, at) => {
    if (open !== -1) {
      const hit = starts.at(-1)
      if (line === CLOSE_LINE) {
        if (hit && hit.close === -1) {
          hit.open = open
          hit.close = at
        }
        open = -1
      }
    } else if (line === OPEN_LINE) open = at
    else if (DOCUMENT_HEADING.test(line)) documentAt = at
    else if (PASSAGE_HEADING.test(line)) {
      starts.push({ at: documentAt ?? at, open: -1, close: -1 })
      documentAt = null
    }
  })
  const between = (from: number, to: number) => lines.slice(from, to).join('\n')
  const hits = starts
    .filter((start) => start.close !== -1)
    .map((start, nth, all) => ({
      heading: between(start.at, start.open),
      body: between(start.open + 1, start.close),
      after: between(start.close + 1, all[nth + 1]?.at ?? lines.length),
    }))
  return { head: between(0, starts[0]?.at ?? lines.length), hits }
}

const shown = (hit: Hit, body: string): string => [hit.heading, OPEN_LINE, body, CLOSE_LINE, hit.after].join('\n')

const headingOnly = (hit: Hit): string => `${hit.heading}\n${hit.after}`

function cut(hit: Hit, share: number): string {
  const whole = shown(hit, hit.body)
  if (whole.length <= share) return whole
  const room = Math.max(share - (whole.length - hit.body.length) - CUT_NOTE.length - 1, 0)
  return shown(hit, `${hit.body.slice(0, room).trimEnd()}\n${CUT_NOTE}`)
}

export function excerptsOf(value: unknown): number {
  const asked = typeof value === 'string' && value.trim() !== '' ? Number(value) : value
  if (typeof asked !== 'number' || !Number.isInteger(asked)) return DEFAULT_EXCERPTS
  return Math.min(Math.max(asked, 0), MAX_EXCERPTS)
}

function listedNote(from: number, to: number): string {
  const which = from === to ? `Passage ${from} shows` : `Passages ${from} to ${to} show`
  return (
    `(${which} the heading only. Pass \`excerpts\` (up to ${MAX_EXCERPTS}) for more texts in one answer, ` +
    'or read one with `passage-read` by the citation in its heading.)\n'
  )
}

export function fittedHits(text: string, budget: number = HIT_TEXT_BUDGET, excerpts: number = MAX_EXCERPTS): string {
  const { head, hits } = hitsOf(text)
  if (hits.length === 0) return text
  const listed = hits.slice(excerpts).map(headingOnly)
  const note = listed.length > 0 ? [listedNote(excerpts + 1, hits.length)] : []
  const kept = hits.slice(0, excerpts)
  const joined = (bodies: readonly string[]) => [head, ...bodies, ...note, ...listed].join('\n')
  const whole = joined(kept.map((hit) => shown(hit, hit.body)))
  if (whole.length <= budget || kept.length === 0) return whole
  const share = Math.floor((budget - joined([]).length) / kept.length) - 1
  return share > 0 ? joined(kept.map((hit) => cut(hit, share))) : whole
}
