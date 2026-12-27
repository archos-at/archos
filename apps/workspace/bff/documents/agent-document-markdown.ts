import { AI_PROVENANCE_PROPERTIES, type AiProvenanceMarking } from '@/lib/ai-provenance'
import { platformOpenings, type DocumentBranding, type DocumentOpening } from './branding'
import type { GeneratedRendering } from './generated'

export const AGENT_DOCUMENT_MEDIA_TYPE = 'text/markdown'

type FooterParts = Pick<
  DocumentBranding,
  'productName' | 'tagline' | 'prose' | 'disclaimer' | 'footerLine' | 'aiGeneratorName'
>

// Art. 50 AI Act guidelines (2026-11-05, point 36): the AI label goes at the top of what an agent sends.
const openingText = ({ headerLine, aiDisclosure }: DocumentOpening): string =>
  `${headerLine}\n\n*${aiDisclosure}*`

const footerText = (parts: FooterParts, marking: string): string =>
  [
    '---',
    `**${parts.productName} — ${parts.tagline}**`,
    parts.prose,
    parts.disclaimer,
    parts.footerLine,
    `<!-- ${parts.aiGeneratorName} -->`,
    `\`\`\`\n${marking}\n\`\`\``,
  ].join('\n\n')

const NAMED_SLOTS = { product: '\uE000', organization: '\uE001', generator: '\uE002' } as const
const ANY_LINE = '\uE003'
const LONGEST_NAME = 300

const ANY_MARKING =
  `${AI_PROVENANCE_PROPERTIES.generated}=true; ` +
  `${AI_PROVENANCE_PROPERTIES.generator}=${NAMED_SLOTS.generator}; ${ANY_LINE}`

function stampPattern(text: string, end: string, flags = ''): RegExp {
  const literal = text
    .trim()
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .replaceAll('\n', '\\r?\\n')
    .replaceAll(ANY_LINE, '.*')
  const source = Object.entries(NAMED_SLOTS).reduce(
    (pattern, [name, slot]) =>
      pattern.replace(slot, `(?<${name}>.{1,${LONGEST_NAME}}?)`).replaceAll(slot, `\\k<${name}>`),
    literal
  )
  // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp -- our own template, its wording escaped and its names bounded, so a long line stays cheap
  return new RegExp(`^${source}${end}`, flags)
}

function withoutFooters(
  text: string,
  branding: DocumentBranding,
): { text: string; generator: string | null } {
  const ownWording = { ...branding, aiGeneratorName: NAMED_SLOTS.generator }
  const anyWording = {
    productName: NAMED_SLOTS.product,
    tagline: ANY_LINE,
    prose: ANY_LINE,
    disclaimer: ANY_LINE,
    footerLine: ANY_LINE,
    aiGeneratorName: NAMED_SLOTS.generator,
  }
  let generator: string | null = null
  const stripped = [ownWording, anyWording].reduce(
    (rest, parts) =>
      rest.replace(
        stampPattern(footerText(parts, ANY_MARKING), '$', 'gm'),
        (block: string, ...args) => {
          const found = args.at(-1) as { product?: string; generator: string }
          const product = found.product ?? branding.productName
          if (product !== found.generator && product !== branding.productName) return block
          generator = found.generator
          return ''
        }
      ),
    text
  )
  return { text: stripped.trim(), generator }
}

function withoutOpenings(text: string, openings: string[]): string {
  const patterns = openings.map((opening) => stampPattern(opening, '(?![^\\r\\n])'))
  let rest = text
  for (;;) {
    const found = patterns.map((pattern) => pattern.exec(rest)).find((match) => match !== null)
    if (!found) return rest
    rest = rest.slice(found[0].length).trimStart()
  }
}

function withoutStamp(text: string, branding: DocumentBranding): string {
  const { product, organization } = NAMED_SLOTS
  const { text: body, generator } = withoutFooters(text, branding)
  const undisclosed = withoutOpenings(
    body,
    [branding, ...platformOpenings(product, organization)].map(openingText)
  )
  if (undisclosed !== body || generator === null) return undisclosed
  return withoutOpenings(
    body,
    platformOpenings(generator, organization).map(({ headerLine }) => headerLine)
  )
}

export function renderAgentDocumentMarkdown(
  body: string,
  marking: AiProvenanceMarking,
  branding: DocumentBranding,
): GeneratedRendering {
  const text = `${openingText(branding)}\n\n${withoutStamp(body, branding)}\n\n${footerText(branding, marking)}\n`
  return {
    bytes: new TextEncoder().encode(text),
    contentType: AGENT_DOCUMENT_MEDIA_TYPE,
    marking,
  }
}
