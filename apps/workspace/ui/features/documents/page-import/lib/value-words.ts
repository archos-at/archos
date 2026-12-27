import type { PhrasingContent } from 'mdast'

export type LinkIn = (destination: string, label: string) => PhrasingContent[] | null

const ADDRESS = /(https?:\/\/[^\s,]+[^\s,.;:!?)])/i

const words = (value: string): PhrasingContent[] => (value === '' ? [] : [{ type: 'text', value }])

function plainValue(value: string, linkIn: LinkIn): PhrasingContent[] {
  return value.split(/(,\s+)/).flatMap((part) => {
    if (/^,\s+$/.test(part)) return words(part)
    const whole = /[/%]/.test(part) && !ADDRESS.test(part) ? linkIn(part, '') : null
    if (whole) return whole
    return part.split(ADDRESS).flatMap((piece): PhrasingContent[] => (ADDRESS.test(piece) ? [{ type: 'link', url: piece, children: words(piece) }] : words(piece)))
  })
}

/** A property's value, whose relations are written `Title (path or address)`. */
export function valueWords(value: string, linkIn: LinkIn): PhrasingContent[] {
  const out: PhrasingContent[] = []
  let from = 0
  for (let open = value.indexOf(' ('); open !== -1; open = value.indexOf(' (', open + 1)) {
    const lead = /^,?\s*/.exec(value.slice(from, open))?.[0] ?? ''
    const label = value.slice(from + lead.length, open)
    for (let close = value.indexOf(')', open); close !== -1; close = value.indexOf(')', close + 1)) {
      const destination = value.slice(open + 2, close)
      if (destination.includes(' (')) break
      const link = linkIn(destination, label)
      if (!link) continue
      out.push(...words(lead), ...link)
      from = close + 1
      open = close
      break
    }
  }
  return [...out, ...plainValue(value.slice(from), linkIn)]
}
