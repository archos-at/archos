export const CALLOUT_DIRECTIVE = 'callout'
export const CALLOUT_TONES = ['note', 'tip', 'warning', 'important'] as const
export type CalloutTone = (typeof CALLOUT_TONES)[number]

export const calloutTone = (tone: string | null | undefined): CalloutTone => CALLOUT_TONES.find((known) => known === tone) ?? 'note'

export const TOGGLE_DIRECTIVE = 'details'

export const COLUMNS_DIRECTIVE = 'columns'
export const COLUMN_DIRECTIVE = 'column'
export const MAX_COLUMNS = 4

const LAYOUT_DIRECTIVES: readonly string[] = [CALLOUT_DIRECTIVE, COLUMNS_DIRECTIVE, COLUMN_DIRECTIVE]
export const isLayoutDirective = (name: string): boolean => LAYOUT_DIRECTIVES.includes(name)

export const PAGE_CARD_DIRECTIVE = 'page'
export const FILE_CARD_DIRECTIVE = 'file'
export type CardDirective = typeof PAGE_CARD_DIRECTIVE | typeof FILE_CARD_DIRECTIVE
export const isCardDirective = (name: string): name is CardDirective => name === PAGE_CARD_DIRECTIVE || name === FILE_CARD_DIRECTIVE

export const CONTENTS_DIRECTIVE = 'contents'
export const OPEN_POINTS_DIRECTIVE = 'open-points'
export const PERSON_DIRECTIVE = 'person'

export const LEAF_DIRECTIVES = [PAGE_CARD_DIRECTIVE, FILE_CARD_DIRECTIVE, CONTENTS_DIRECTIVE, OPEN_POINTS_DIRECTIVE] as const

const WITHIN_BRACKETS = String.raw`(?:\\.|\[(?:\\.|[^[\]\\\n]){0,200}\]|[^[\]\\\n])`
const WITHIN_BRACES = String.raw`(?:"[^"\n]*"|'[^'\n]*'|[^"'}\n])*`
const MARKERS = String.raw`[ \t]*(?:(?:>|(?:[-*+]|\d{1,9}[.)])(?=[ \t]))[ \t]*)*`

const LEAF_LINE = new RegExp(`^(${MARKERS})::(${LEAF_DIRECTIVES.join('|')})(?:\\[(${WITHIN_BRACKETS}*)\\])?(?:\\{(${WITHIN_BRACES})\\})?[ \\t]*$`)
const PERSON = new RegExp(String.raw`(?<![:\\]):${PERSON_DIRECTIVE}\[(${WITHIN_BRACKETS}{1,200})\]\{([^}\n]{0,200})\}`, 'g')
const BRACKETED = new RegExp(String.raw`^\[(${WITHIN_BRACKETS}*)\]`)

const attributeNamed = (name: string): RegExp => new RegExp(String.raw`(?:^|\s)${name}=(?:"([^"]*)"|'([^']*)'|([^\s"'=<>]+)(?=\s|$))`)
const HREF = attributeNamed('href')
const PROJECT = attributeNamed('project')
const USER = attributeNamed('user')

const attributeIn = (attributes: string, name: RegExp): string => {
  const match = name.exec(attributes)
  return (match?.[1] ?? match?.[2] ?? match?.[3] ?? '').trim()
}

const linkTarget = (href: string): string =>
  href.replace(/[ \t\\()<>]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`)

export const bracketedLabel = (text: string): string | null => BRACKETED.exec(text)?.[1].trim() ?? null

export interface LeafText {
  markers: string
  text: string
}

export function leafDirectiveText(line: string): LeafText | null {
  const match = line.includes('::') ? LEAF_LINE.exec(line) : null
  if (!match) return null
  const [, markers, name, written = '', attributes = ''] = match
  const label = written.trim()
  if (isCardDirective(name)) {
    const href = attributeIn(attributes, HREF)
    return href ? { markers, text: `[${label || href}](${linkTarget(href)})` } : null
  }
  if (name === CONTENTS_DIRECTIVE) return label ? null : { markers, text: '' }
  return label || attributeIn(attributes, PROJECT) ? { markers, text: label } : null
}

export const withPersonsNamed = (text: string): string =>
  text.replace(PERSON, (whole, name: string, attributes: string) => (name.trim() && attributeIn(attributes, USER) ? `@${name.trim()}` : whole))
