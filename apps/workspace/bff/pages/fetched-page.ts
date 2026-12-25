import { stretchesOf } from '@/lib/text/code-fence'
import { isPageIcon, pageIconIn } from './page-icon'
import type { EditPageRequest, LeftOut } from './page-wire'
import { withoutBlankEdges } from './page-text'
import { nameOfIcon, writeParts } from './tagged-blocks'
import { taggedParts } from './tagged-tree'

export interface TakenOver<Content> {
  readonly content: Content
  readonly leftOut: readonly LeftOut[]
}

const OPENING = /^(?:[^\n]*\n)?[ \t]*<page\b([^>\n]*)>/
const WRAPPED = /^\s*<(?:ancestor-path|properties|iconMetadata|content|blank-page)>/
const ICON = /\sicon="([^"]+)"/
const PROPERTIES = /<properties>\s*([\s\S]*?)\s*<\/properties>/
const CONTENT = '<content>'

const DATE_PART = /^date:(.+):(start|end|is_datetime)$/
const OWN_KEYS = new Set(['title', 'url'])
const CHECKED: Readonly<Record<string, string>> = { __YES__: '☑', __NO__: '☐' }

type Properties = Readonly<Record<string, unknown>>

const momentOf = (value: unknown, isTimed: boolean): string => (typeof value !== 'string' ? '' : isTimed ? `${value.slice(0, 16).replace('T', ' ')} UTC` : value.slice(0, 10))

function dateValue(properties: Properties, name: string): string {
  const timed = Number(properties[`date:${name}:is_datetime`]) === 1
  const [start, end] = ['start', 'end'].map((part) => momentOf(properties[`date:${name}:${part}`], timed))
  return [start, end].filter(Boolean).join(' – ')
}

const MOMENT = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/

const listed = (value: unknown): unknown[] => (Array.isArray(value) ? value : [value]).filter((one) => one !== null && one !== undefined && one !== '')

const HIDDEN_REFERENCE = /^(?!https?:)[a-z][a-z-]*:\/\//i

function valueText(value: unknown): string | null {
  const values = listed(value).map(String)
  if (values.length > 0 && values.every((one) => HIDDEN_REFERENCE.test(one))) return null
  const isLinks = values.every((one) => /^https?:\/\/\S+$/.test(one))
  if (isLinks && Array.isArray(value)) return values.map((one, at) => `[${at + 1}](${one})`).join(', ')
  return values.map((one) => CHECKED[one] ?? (MOMENT.test(one) ? momentOf(one, true) : one)).join(', ')
}

function propertyLines(properties: Properties, title: string, leftOut: LeftOut[]): string {
  const names = new Set(Object.keys(properties).map((key) => DATE_PART.exec(key)?.[1] ?? key))
  const lines = [...names].flatMap((name) => {
    if (OWN_KEYS.has(name) || properties[name] === title) return []
    const value = name in properties ? valueText(properties[name]) : dateValue(properties, name)
    if (value === null) leftOut.push({ kind: 'property', name })
    return value ? [`**${name.replace(/^userDefined:/, '')}:** ${value.replace(/\s*\n\s*/g, ' ')}`] : []
  })
  return lines.join('\\\n')
}

function parsed(json: string): Properties | null {
  try {
    const value: unknown = JSON.parse(json)
    return typeof value === 'object' && value !== null ? (value as Properties) : null
  } catch {
    return null
  }
}

interface FetchedPage {
  readonly icon: string | null
  readonly properties: Properties
  readonly body: string
}

function bodyIn(inside: string): string {
  const from = inside.indexOf(CONTENT)
  if (from < 0) return ''
  const body = inside.slice(from + CONTENT.length)
  const end = body.lastIndexOf('</content>')
  return end < 0 ? body.replace(/\s*<\/page>\s*$/, '') : body.slice(0, end)
}

/** The page within what a fetch answers, whether its whole answer was sent, the text of it, or only what the page holds. */
function fetchedIn(markdown: string): FetchedPage | null {
  const answer = markdown.startsWith('{"') ? parsed(markdown)?.text : undefined
  const text = typeof answer === 'string' ? answer : markdown
  const [opening = '', attributes = ''] = OPENING.exec(text) ?? []
  const inside = text.slice(opening.length)
  if (!(opening === '' ? inside.trimStart().startsWith(CONTENT) : WRAPPED.test(inside))) return null
  const head = inside.split(CONTENT, 1)[0] ?? ''
  return { icon: ICON.exec(attributes)?.[1] ?? null, properties: parsed(PROPERTIES.exec(head)?.[1] ?? '') ?? {}, body: bodyIn(inside) }
}

function unwrapped(page: FetchedPage, title: string, leftOut: LeftOut[]): string {
  if (page.icon && !isPageIcon(page.icon)) leftOut.push({ kind: 'icon', name: nameOfIcon(page.icon) })
  return [propertyLines(page.properties, title, leftOut), withoutBlankEdges(page.body)].filter((text) => text.trim() !== '').join('\n\n')
}

function taken(source: string, leftOut: LeftOut[], finish: (text: string) => string = (text) => text): string {
  const parts = taggedParts(source)
  return parts.every((part) => typeof part === 'string') ? source : finish(writeParts(parts, { leftOut }))
}

/** A fence named html is drawn here, and over there it is a listing. */
const listingsOf = (text: string): string =>
  stretchesOf(text)
    .map((stretch) => (stretch.code ? stretch.text.replace(/^([^\n`~]*(?:`{3,}|~{3,}))html(?=\s|$)/, '$1markup') : stretch.text))
    .join('\n')

const asPage = (text: string): string => withoutBlankEdges(listingsOf(text))

/** Another tool's page as a page here: its tags become our blocks, and what cannot come along is named. */
export function takeOverPage(markdown: string, title = ''): TakenOver<string> {
  const leftOut: LeftOut[] = []
  const sent = markdown.replaceAll('\r\n', '\n')
  const page = fetchedIn(sent)
  if (!page) return { content: taken(sent, leftOut, asPage), leftOut }
  return { content: asPage(taken(unwrapped(page, title, leftOut), leftOut)), leftOut }
}

export function iconOfFetched(markdown: string): string | null {
  return pageIconIn(fetchedIn(markdown)?.icon)
}

export function takeOverChange({ edits, insert, wholeText }: EditPageRequest): TakenOver<EditPageRequest> {
  const leftOut: LeftOut[] = []
  const whole = wholeText === undefined ? null : takeOverPage(wholeText)
  return {
    content: {
      ...(edits && { edits: edits.map((edit) => ({ ...edit, newText: taken(edit.newText, leftOut) })) }),
      ...(insert && { insert: insert.map((one) => ({ ...one, markdown: taken(one.markdown, leftOut) })) }),
      ...(whole && { wholeText: whole.content }),
    },
    leftOut: [...leftOut, ...(whole?.leftOut ?? [])],
  }
}
