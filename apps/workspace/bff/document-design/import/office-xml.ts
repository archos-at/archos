import { partNamed, xmlAttributes, xmlElements, type OoxmlEntries } from '@/lib/documents/ooxml-check'

export const decoder = new TextDecoder('utf-8', { fatal: false })

export function text(entries: OoxmlEntries, path: string): string | null {
  const part = partNamed(entries, path)
  return part ? decoder.decode(entries[part]) : null
}

export interface Element {
  readonly attributes: Record<string, string>
  readonly body: string
}

const OPENING_TAG = /<(?:[\w.-]+:)?([\w.-]+)\b([^>]*?)(\/?)>/g
const CLOSING_TAG = /<\/(?:[\w.-]+:)?([\w.-]+)\s*>/g

function closingOf(xml: string, localName: string, from: number): RegExpExecArray | null {
  CLOSING_TAG.lastIndex = from
  for (let match = CLOSING_TAG.exec(xml); match; match = CLOSING_TAG.exec(xml)) if (match[1] === localName) return match
  return null
}

export function elements(xml: string, localName: string): Element[] {
  const found: Element[] = []
  let inside = 0
  for (const match of xml.matchAll(OPENING_TAG)) {
    if (match.index < inside || match[1] !== localName) continue
    const start = match.index + match[0].length
    const closing = match[3] === '/' ? null : closingOf(xml, localName, start)
    if (match[3] !== '/' && !closing) break
    found.push({ attributes: xmlAttributes(match[2]), body: closing ? xml.slice(start, closing.index) : '' })
    if (closing) inside = closing.index + closing[0].length
  }
  return found
}

export const first = (xml: string | undefined, localName: string): Element | null => (xml === undefined ? null : (elements(xml, localName)[0] ?? null))

export function attribute(attributes: Record<string, string> | undefined, localName: string): string | undefined {
  if (!attributes) return undefined
  const key = Object.keys(attributes).find((name) => name === localName || name.endsWith(`:${localName}`))
  return key === undefined ? undefined : attributes[key]
}

export function numberOf(value: string | undefined): number | null {
  if (value === undefined) return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

export function relationships(entries: OoxmlEntries, part: string): Map<string, string> {
  const slash = part.lastIndexOf('/')
  const folder = part.slice(0, slash)
  const rels = text(entries, `${folder}/_rels/${part.slice(slash + 1)}.rels`)
  const targets = new Map<string, string>()
  for (const relationship of rels ? xmlElements(rels, 'Relationship') : []) {
    if (!relationship.Id || !relationship.Target || (relationship.TargetMode ?? '').toLowerCase() === 'external') continue
    targets.set(relationship.Id, resolvePath(folder, relationship.Target))
  }
  return targets
}

function resolvePath(folder: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1)
  const parts = folder.split('/').filter(Boolean)
  for (const step of target.split('/')) {
    if (step === '..') parts.pop()
    else if (step !== '.' && step !== '') parts.push(step)
  }
  return parts.join('/')
}

const OFF = new Set(['0', 'false', 'off'])

/** Whether a run or paragraph switches this property on (`<w:b/>`, `<w:caps w:val="0"/>`); null where it says nothing. */
export function switched(xml: string | undefined, localName: string): boolean | null {
  const found = first(xml, localName)
  return found ? !OFF.has(attribute(found.attributes, 'val') ?? '') : null
}

export const hexOf = (value: string | undefined): string | null => (value && /^[0-9a-f]{6}$/i.test(value) ? `#${value.toLowerCase()}` : null)

const COLOURLESS = 24

export function isColoured(hex: string): boolean {
  const channels = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16))
  return Math.max(...channels) - Math.min(...channels) > COLOURLESS
}
