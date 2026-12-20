import { SaxesParser } from 'saxes'

export const MAX_BCF_XML_CHARS = 4 * 1024 * 1024
export const MAX_BCF_XML_ELEMENTS = 100_000
export const MAX_BCF_XML_DEPTH = 32

export interface XmlElement {
  /** The local name: `Topic`, never `bcf:Topic`. */
  name: string
  attributes: Readonly<Record<string, string>>
  children: XmlElement[]
  text: string
}

export class BcfXmlError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'BcfXmlError'
  }
}

const localName = (name: string): string => name.slice(name.indexOf(':') + 1)

/** saxes knows only XML's five entities and reads no DTD; a `<!DOCTYPE>` is refused, since BCF declares none. */
export function parseBcfXml(source: string): XmlElement {
  if (source.length > MAX_BCF_XML_CHARS) throw new BcfXmlError('XML part is too large')
  const parser = new SaxesParser({ xmlns: false })
  const stack: XmlElement[] = []
  let root: XmlElement | null = null
  let elements = 0
  parser.on('error', (error) => {
    throw new BcfXmlError(error.message)
  })
  parser.on('doctype', () => {
    throw new BcfXmlError('a document type declaration is not read')
  })
  parser.on('opentag', (tag) => {
    elements += 1
    if (elements > MAX_BCF_XML_ELEMENTS) throw new BcfXmlError('XML part has too many elements')
    if (stack.length >= MAX_BCF_XML_DEPTH) throw new BcfXmlError('XML part nests too deep')
    const attributes: Record<string, string> = {}
    for (const [name, value] of Object.entries(tag.attributes)) {
      if (typeof value === 'string') attributes[localName(name)] = value
    }
    const element: XmlElement = { name: localName(tag.name), attributes, children: [], text: '' }
    const parent = stack.at(-1)
    if (parent) parent.children.push(element)
    else root = element
    stack.push(element)
  })
  const onText = (text: string): void => {
    const current = stack.at(-1)
    if (current) current.text += text
  }
  parser.on('text', onText)
  parser.on('cdata', onText)
  parser.on('closetag', () => {
    stack.pop()
  })
  try {
    parser.write(source).close()
  } catch (error) {
    if (error instanceof BcfXmlError) throw error
    throw new BcfXmlError(error instanceof Error ? error.message : 'not well-formed XML')
  }
  if (!root) throw new BcfXmlError('XML part has no root element')
  return root
}

export const childrenNamed = (element: XmlElement | null | undefined, name: string): XmlElement[] =>
  element ? element.children.filter((child) => child.name === name) : []

export const childNamed = (element: XmlElement | null | undefined, name: string): XmlElement | null =>
  element?.children.find((child) => child.name === name) ?? null

export function childText(element: XmlElement | null | undefined, name: string): string | null {
  const text = childNamed(element, name)?.text.trim()
  return text ? text : null
}

export function descendantsNamed(element: XmlElement | null | undefined, name: string): XmlElement[] {
  if (!element) return []
  const found: XmlElement[] = []
  const walk = (node: XmlElement): void => {
    for (const child of node.children) {
      if (child.name === name) found.push(child)
      walk(child)
    }
  }
  walk(element)
  return found
}

// eslint-disable-next-line no-control-regex
const ILLEGAL_XML = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f￾￿]/g

export function escapeXml(value: string): string {
  return value
    .replace(ILLEGAL_XML, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}
