import type { PhrasingContent, RootContent } from 'mdast'
import { valueWords, type LinkIn } from './value-words'

export interface RowText {
  readonly properties: readonly (readonly [name: string, value: string])[]
  readonly text: string
}

/** Takes the `Name: value` lines a table's row opens with off the page's own text. */
export function rowText(source: string, headers: readonly string[]): RowText {
  const text = source.replace(/^\n+/, '')
  const end = text.search(/\n[ \t]*\n|$/)
  const properties: [string, string][] = []
  for (const line of text.slice(0, end).trimEnd().split('\n')) {
    const name = headers.find((header) => header !== '' && line.startsWith(`${header}:`))
    const last = properties[properties.length - 1]
    if (name !== undefined) properties.push([name, line.slice(name.length + 1).trim()])
    else if (last) last[1] = `${last[1]}, ${line.trim()}`
    else return { properties: [], text: source }
  }
  return { properties, text: text.slice(end) }
}

export function propertiesBlock({ properties }: RowText, linkIn: LinkIn): RootContent[] {
  if (properties.length === 0) return []
  const children = properties.flatMap(([name, value], at): PhrasingContent[] => [
    ...(at > 0 ? [{ type: 'break' as const }] : []),
    { type: 'strong', children: [{ type: 'text', value: `${name}:` }] },
    { type: 'text', value: ' ' },
    ...valueWords(value, linkIn),
  ])
  return [{ type: 'paragraph', children }]
}
