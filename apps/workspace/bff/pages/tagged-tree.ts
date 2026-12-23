import { stretchesOf } from '@/lib/text/code-fence'

export interface TaggedNode {
  readonly tag: string
  readonly attributes: Readonly<Record<string, string>>
  readonly parts: TaggedPart[]
}
export type TaggedPart = string | TaggedNode

const TAGS = new Set(
  [
    'b i s u span br p h1 h2 h3 h4 quote toggle ul ol li todo callout columns column tabs tab mail',
    'meeting-notes meeting-notes-section-notes meeting-notes-section-summary meeting-notes-section-transcript',
    'mention date link-preview equation table-of-contents table colgroup col tr th td',
    'image pdf file audio video bookmark embed external_object_instance page folder database synced-block synced-block-reference custom-block',
  ].flatMap((names) => names.split(' '))
)

const CODE = '(?<![`\\\\])(?<ticks>`+)(?!`)(?:(?!\\n[ \\t]*\\n)[\\s\\S])*?(?<!`)\\k<ticks>(?!`)'
const LISTING = String.raw`(?<!\\)<code>(?<listing>[^\n]*?)</code>`
const TAG = String.raw`(?<!\\)<(?<closes>/?)(?<name>[a-z][a-z0-9_-]*)(?<attributes>(?:\s+[a-z][a-z_-]*="[^"]*")*)\s*(?<empty>/?)>`
const UPLOAD = String.raw`!?\[(?<label>(?:\\.|[^[\]\\])*)\]\((?<upload>(?!https?:|mailto:|tel:)[a-z][a-z-]*://[^)\s]+)\)`
const CITATION = String.raw`\[\^(?<cited>https?://[^\]\s]+)\]`
const MARKUP = new RegExp([CODE, LISTING, TAG, UPLOAD, CITATION].join('|'), 'g')
const ATTRIBUTE = /([a-z][a-z_-]*)="([^"]*)"/g

const ENTITIES: Readonly<Record<string, string>> = { '&quot;': '"', '&apos;': "'", '&lt;': '<', '&gt;': '>', '&amp;': '&' }
const decoded = (value: string): string => value.replace(/&(?:quot|apos|lt|gt|amp);/g, (entity) => ENTITIES[entity] ?? entity)

const node = (tag: string, attributes: TaggedNode['attributes'] = {}, parts: TaggedPart[] = []): TaggedNode => ({ tag, attributes, parts })

const attributesIn = (written: string): Record<string, string> =>
  Object.fromEntries([...written.matchAll(ATTRIBUTE)].map(([, name = '', value = '']) => [name, decoded(value)]))

const RUNS = new Set(['b', 'i', 's', 'u', 'span'])
const continues = (one: TaggedPart | undefined, other: TaggedNode): one is TaggedNode =>
  typeof one === 'object' && one.tag === other.tag && RUNS.has(other.tag) && JSON.stringify(one.attributes) === JSON.stringify(other.attributes)

interface Open {
  readonly node: TaggedNode
  readonly written: string
}

class Reading {
  private readonly top = node('page')
  private open: Open[] = []

  add(part: TaggedPart): void {
    this.addTo((this.open.at(-1)?.node ?? this.top).parts, part)
  }

  private addTo(parts: TaggedPart[], part: TaggedPart): void {
    const last = parts.at(-1)
    if (typeof part === 'string' && typeof last === 'string') parts[parts.length - 1] = last + part
    else if (typeof part === 'object' && continues(last, part)) part.parts.forEach((one) => this.addTo(last.parts, one))
    else if (part !== '') parts.push(part)
  }

  start(started: TaggedNode, written: string): void {
    this.open.push({ node: started, written })
  }

  end(tag: string): void {
    if (!this.open.some((held) => held.node.tag === tag)) return
    while (this.open.at(-1)?.node.tag !== tag) this.giveBack()
    const closed = this.open.pop()
    if (closed) this.add(closed.node)
  }

  finish(): TaggedPart[] {
    while (this.open.length > 0) this.giveBack()
    return this.top.parts
  }

  private giveBack(): void {
    const unclosed = this.open.pop()
    if (!unclosed) return
    this.add(unclosed.written)
    unclosed.node.parts.forEach((part) => this.add(part))
  }
}

function takeMarkup(reading: Reading, written: string, groups: Readonly<Record<string, string | undefined>>): void {
  const { name, closes, empty, attributes = '', upload, label = '', cited, listing } = groups
  if (listing !== undefined) return reading.add(listing === '' ? '' : node('code', {}, [listing.replaceAll('<\\/code>', '</code>')]))
  if (upload !== undefined) return reading.add(node('file', { source: upload }, label === '' ? [] : [label]))
  if (cited !== undefined) return reading.add(node('link-preview', { url: cited }))
  if (name === undefined || !TAGS.has(name)) return reading.add(written)
  if (closes) return reading.end(name)
  const started = node(name, attributesIn(attributes))
  if (empty || name === 'br' || name === 'col') reading.add(started)
  else reading.start(started, written)
}

/** Reads the tags within Markdown; whatever is code, escaped, unknown or never closed stays the text it was. */
export function taggedParts(markdown: string): TaggedPart[] {
  const reading = new Reading()
  stretchesOf(markdown, { math: true }).forEach(({ code, text }, at) => {
    if (at > 0) reading.add('\n')
    if (code) return reading.add(text)
    let from = 0
    for (const match of text.matchAll(MARKUP)) {
      reading.add(text.slice(from, match.index))
      takeMarkup(reading, match[0], match.groups ?? {})
      from = match.index + match[0].length
    }
    reading.add(text.slice(from))
  })
  return reading.finish()
}
