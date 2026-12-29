const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' }

export function decodeEntities(text: string, named: Record<string, string> = NAMED): string {
  if (!text.includes('&')) return text
  return text.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w{2,12}));/gi, (all, hex: string | undefined, decimal: string | undefined, name: string | undefined) => {
    if (name !== undefined) return named[name] ?? named[name.toLowerCase()] ?? all
    const code = hex === undefined ? Number(decimal) : Number.parseInt(hex, 16)
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
  })
}

export interface Reader {
  /** `name` without its namespace prefix; `attribute` reads one of the tag's, by local name. */
  open?: (name: string, attribute: (name: string) => string | null, empty: boolean) => void
  close?: (name: string) => void
  text?: (text: string) => void
}

const localName = (name: string): string => name.slice(name.indexOf(':') + 1)

function attributeOf(tag: string, wanted: string): string | null {
  // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp -- a name out of this program, tried on one tag
  const found = new RegExp(`(?:^|[\\s:])${wanted}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(tag)
  return found ? decodeEntities(found[1] ?? found[2] ?? '') : null
}

/** Goes once through a document, tag by tag. A tag that never ends ends the document; nothing is ever kept. */
export function readXml(xml: string, reader: Reader): void {
  let position = 0
  while (position < xml.length) {
    const start = xml.indexOf('<', position)
    const until = start < 0 ? xml.length : start
    if (until > position) reader.text?.(decodeEntities(xml.slice(position, until)))
    if (start < 0) return
    if (xml.startsWith('<!--', start)) {
      const end = xml.indexOf('-->', start)
      position = end < 0 ? xml.length : end + 3
    } else if (xml.startsWith('<![CDATA[', start)) {
      const end = xml.indexOf(']]>', start)
      reader.text?.(xml.slice(start + 9, end < 0 ? xml.length : end))
      position = end < 0 ? xml.length : end + 3
    } else {
      const end = xml.indexOf('>', start)
      if (end < 0) return
      position = end + 1
      const mark = xml[start + 1]
      if (mark === '?' || mark === '!') continue
      if (mark === '/') {
        reader.close?.(localName(xml.slice(start + 2, end).trim()))
        continue
      }
      const empty = xml[end - 1] === '/'
      const tag = xml.slice(start + 1, empty ? end - 1 : end)
      const space = tag.search(/\s/)
      const name = localName(space < 0 ? tag : tag.slice(0, space))
      reader.open?.(name, (wanted) => (space < 0 ? null : attributeOf(tag.slice(space), wanted)), empty)
      if (empty) reader.close?.(name)
    }
  }
}

/** The targets of a part's relationships by their id, as names in the archive. */
export function relationsOf(xml: string | null, part: string): Map<string, { target: string; type: string }> {
  const relations = new Map<string, { target: string; type: string }>()
  if (xml === null) return relations
  const folder = part.split('/').slice(0, -1)
  readXml(xml, {
    open(name, attribute) {
      if (name !== 'Relationship' || attribute('TargetMode') === 'External') return
      const target = attribute('Target') ?? ''
      const way = target.startsWith('/') ? [] : [...folder]
      for (const step of target.split('/')) {
        if (step === '..') way.pop()
        else if (step !== '' && step !== '.') way.push(step)
      }
      relations.set(attribute('Id') ?? '', { target: way.join('/'), type: (attribute('Type') ?? '').split('/').pop() ?? '' })
    },
  })
  return relations
}

export const relationsPath = (part: string): string => part.replace(/([^/]+)$/, '_rels/$1.rels')
