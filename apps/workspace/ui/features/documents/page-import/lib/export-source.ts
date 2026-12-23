import { closesCodeFence, openingCodeFence, type CodeFence } from '@/lib/text/code-fence'

type Stretch = { readonly code: boolean; readonly text: string }

const CODE_SPAN = /(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)|\$\$[\s\S]*?\$\$/g
const COMMENT = /(?<!\\)<!--[\s\S]*?-->/g
const ANCHOR = /(?<!\\)<a\s[^<>]*?href="([^"<>]*)"[^<>]*>([\s\S]*?)<\/a>/gi
const PICTURE = /(?<!\\)<img\s([^<>]*?)\/?>/gi
const TAG = /(?<!\\)<(\/?)([a-z][a-z0-9-]*)((?:\s[^<>]*)?)\/?>/gi
const DIRECTIVE_LINE = /^([ \t]*(?:[-*+>][ \t]+)*)(:{2,})/gm

const BLOCK_TAGS = ['aside', 'details', 'summary']
const UNWRAPPED_TAGS = ['a', 'abbr', 'b', 'big', 'center', 'cite', 'div', 'em', 'figcaption', 'figure', 'font', 'i', 'ins', 'kbd', 'mark', 'p', 'q', 's', 'small', 'span', 'strong', 'sub', 'sup', 'u']

const attribute = (attributes: string, name: string): string => new RegExp(`(?:^|\\s)${name}="([^"]*)"`, 'i').exec(attributes)?.[1] ?? ''

const encodedDestination = (destination: string): string =>
  destination.replace(/[\s()<>\\]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`)

function withoutHtml(text: string): string {
  return text
    .replace(COMMENT, '')
    .replace(ANCHOR, (_, href: string, label: string) => `[${label}](${encodedDestination(href)})`)
    .replace(PICTURE, (_, attributes: string) => `![${attribute(attributes, 'alt')}](${encodedDestination(attribute(attributes, 'src'))})`)
    .replace(TAG, (tag, _close: string, name: string) => {
      const known = name.toLowerCase()
      if (BLOCK_TAGS.includes(known)) return tag
      if (known === 'br') return '<br>'
      return UNWRAPPED_TAGS.includes(known) ? '' : `\\${tag}`
    })
    .replace(/^[ \t]*<br>[ \t]*$/gm, '')
}

const LONGEST_DESTINATION = 2_000

function withWholeDestinations(text: string, holds: (destination: string) => boolean): string {
  let out = ''
  let from = 0
  for (let at = text.indexOf('](', from); at !== -1; at = text.indexOf('](', from)) {
    const start = at + 2
    const line = text.slice(start, start + LONGEST_DESTINATION).split('\n', 1)[0] as string
    let end = line.indexOf(')')
    while (end !== -1 && !holds(line.slice(0, end))) end = line.indexOf(')', end + 1)
    out += text.slice(from, start)
    from = start
    if (end === -1) continue
    out += encodedDestination(line.slice(0, end))
    from = start + end
  }
  return out + text.slice(from)
}

function outsideCodeSpans(text: string, change: (text: string) => string): string {
  let out = ''
  let from = 0
  for (const span of text.matchAll(CODE_SPAN)) {
    out += change(text.slice(from, span.index)) + span[0]
    from = span.index + span[0].length
  }
  return out + change(text.slice(from))
}

export function stretchesOf(source: string): Stretch[] {
  const stretches: { code: boolean; lines: string[] }[] = []
  let fence: CodeFence | null = null
  const add = (code: boolean, line: string) => {
    const last = stretches[stretches.length - 1]
    if (last?.code === code) last.lines.push(line)
    else stretches.push({ code, lines: [line] })
  }
  for (const line of source.split('\n')) {
    if (fence) {
      add(true, line)
      if (closesCodeFence(line, fence)) fence = null
      continue
    }
    fence = openingCodeFence(line.replace(/^([ \t]*)[-*+] /, '$1  '))
    add(fence !== null, line)
  }
  return stretches.map(({ code, lines }) => ({ code, text: lines.join('\n') }))
}

/** The page's own text with every link whole and every tag either understood or kept as the words it was typed as. */
export function cleanSource(source: string, holds: (destination: string) => boolean): string {
  return stretchesOf(source)
    .map(({ code, text }) => {
      if (code) return text
      return outsideCodeSpans(text.replace(DIRECTIVE_LINE, '$1\\$2'), (piece) => withoutHtml(withWholeDestinations(piece, holds)))
    })
    .join('\n')
}
