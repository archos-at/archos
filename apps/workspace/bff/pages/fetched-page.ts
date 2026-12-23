import { stretchesOf } from '@/lib/text/code-fence'
import { isPageIcon } from './page-icon'
import type { EditPageRequest, LeftOut } from './page-wire'
import { withoutBlankEdges } from './page-text'
import { writeParts } from './tagged-blocks'
import { taggedParts } from './tagged-tree'

export interface TakenOver<Content> {
  readonly content: Content
  readonly leftOut: readonly LeftOut[]
}

const ENVELOPE = /^[^\n]*\n?<page url="[^"]*"[^>\n]*>\s*(?:<ancestor-path>[\s\S]*?<\/ancestor-path>\s*)?<properties>\s*(\{[\s\S]*?\})\s*<\/properties>([\s\S]*)$/
const ICON = /^[^\n]*\n?<page url="[^"]*"[^>\n]*? icon="([^"]+)"/
const BODY = /<content>\n?([\s\S]*)<\/content>/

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
    return JSON.parse(json) as Properties
  } catch {
    return null
  }
}

function unwrapped(markdown: string, title: string, leftOut: LeftOut[]): string {
  const [, json = '', rest = ''] = ENVELOPE.exec(markdown) ?? []
  const properties = json === '' ? null : parsed(json)
  if (!properties) return markdown
  return [propertyLines(properties, title, leftOut), BODY.exec(rest)?.[1] ?? ''].filter((text) => text.trim() !== '').join('\n\n')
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

/** Another tool's page as a page here: its tags become our blocks, and what cannot come along is named. */
export function takeOverPage(markdown: string, title = ''): TakenOver<string> {
  const leftOut: LeftOut[] = []
  return { content: taken(unwrapped(markdown.replaceAll('\r\n', '\n'), title, leftOut), leftOut, (text) => withoutBlankEdges(listingsOf(text))), leftOut }
}

export function iconOfFetched(markdown: string): string | null {
  const icon = ENVELOPE.test(markdown) ? ICON.exec(markdown)?.[1] : undefined
  return icon && isPageIcon(icon) ? icon : null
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
