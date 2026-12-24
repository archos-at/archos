import type { CitedSource } from '@/lib/pages/cited-sources-wire'
import { citationKey, citationsIn, writtenCitation, type PageCitation } from '@/lib/text/page-citations'
import { buildPdf, type PdfLine } from '../_fixtures/sample-pdf'

const PROJECT = '6f0f3b3e-2f0a-4f43-9f7e-1d0d2b1c9a01'
const id = (tail: string): string => `00000000-0000-4000-8000-0000000000${tail}`
const STATICS = id('61')
const MINUTES = id('62')
const TEMPLATE = id('63')
const LOST = id('69')
const GUIDE = 'beispiel-leitfaden-brandschutz.pdf'

const LOAD = 'Die tragende Wand zwischen Küche und Wohnraum nimmt die Lasten der Decke auf.'
const ESCAPE = 'Der Fluchtweg darf nicht länger als 40 m sein.'
const DECISION = 'Die Fassade wird in Lärche ausgeführt.'

const cite = (label: string, stated: Partial<PageCitation>): string => writtenCitation({ document: null, url: null, page: null, clause: null, quote: null, ...stated, label })

const LOAD_SOURCE = cite('Statik Wohnbau Nord, S. 2', { document: STATICS, page: 2, quote: LOAD })
const GUIDE_SOURCE = cite('Beispiel-Leitfaden Brandschutz, Punkt 5.1, S. 1', { document: GUIDE, page: 1, clause: '5.1', quote: ESCAPE })

export const CITED_PAGE = `Die Wand zwischen Küche und Wohnraum bleibt stehen, weil sie die Decke trägt${LOAD_SOURCE}. Der Fluchtweg im 2. OG ist 38 m lang und damit kurz genug${GUIDE_SOURCE}${LOAD_SOURCE}.

## Fassade

- Die Verkleidung kommt in Lärche${cite('Jurysitzung vom 4. März', { document: MINUTES, quote: DECISION })}
- Ein Anstrich ist nicht vorgesehen${cite('Statik Wohnbau Nord, S. 3', { document: STATICS, page: 3, quote: 'Ein Anstrich ist vorgesehen.' })}
- Zur Pflege der Oberfläche gibt es ein Merkblatt${cite('Merkblatt Holzfassaden', { url: 'https://example.org/merkblatt-holzfassaden', quote: 'Unbehandeltes Holz vergraut.' })}

| Bauteil | Vorgabe |
| :-- | :-- |
| Dach | Vorlage des Büros${cite('Bürovorlage Dachaufbau, S. 1', { document: TEMPLATE, page: 1 })} |
| Keller | Altes Gutachten${cite('Bodengutachten', { document: LOST, page: 7 })} |

Der erste Satz stimmt auch für das 3. OG${LOAD_SOURCE}.
`

type Told = Pick<CitedSource, 'title' | 'kind' | 'fileName'> & Partial<CitedSource>

const stored = (documentId: string, title: string, fileName: string, more: Partial<CitedSource> = {}): Told => ({
  title,
  kind: 'project',
  fileName,
  documentId,
  shelf: 'project',
  projectId: PROJECT,
  href: `/app/projects/${PROJECT}/files?doc=${documentId}`,
  ...more,
})

const KNOWN: Readonly<Record<string, Told>> = {
  [STATICS]: stored(STATICS, 'Statik Wohnbau Nord.pdf', 'Statik Wohnbau Nord.pdf'),
  [MINUTES]: stored(MINUTES, 'Jurysitzung vom 4. März', 'Jurysitzung vom 4. März.md'),
  [TEMPLATE]: stored(TEMPLATE, 'Bürovorlage Dachaufbau.pdf', 'Bürovorlage Dachaufbau.pdf', { kind: 'office', shelf: 'office', projectId: null, href: `/app/library?doc=${TEMPLATE}` }),
  [GUIDE]: { title: 'Beispiel-Leitfaden Brandschutz', kind: 'building_law', fileName: GUIDE, shelf: 'base' },
}

const REGIONS: CitedSource['regions'] = [{ box: [0.1, 0.12, 0.92, 0.15] }]

function toldOf(citation: PageCitation): CitedSource {
  const { label, document, url, page, clause, quote } = citation
  const nothing = { documentId: null, fileName: null, collection: null, shelf: null, projectId: null, href: null, publicUrl: null }
  const place = { ...nothing, key: citationKey(citation), page, clause, quote }
  if (url) return { ...place, title: label, kind: 'web', publicUrl: url, standing: quote ? 'unread' : 'unquoted' }
  const known = KNOWN[document ?? '']
  if (!known) return { ...place, title: label, kind: 'project', standing: 'no-document' }
  const stands = quote === LOAD || quote === ESCAPE || quote === DECISION
  return { ...place, ...known, standing: quote ? (stands ? 'verbatim' : 'absent') : 'unquoted', ...(quote === LOAD && { regions: REGIONS }) }
}

const sheet = (heading: string, ...lines: string[]): PdfLine[] => [[heading, 18, true], ['', 12, false], ...lines.map((line): PdfLine => [line, 11, false])]
const SHEETS: Readonly<Record<string, () => Uint8Array<ArrayBuffer>>> = {
  [STATICS]: () => buildPdf([sheet('Statik Wohnbau Nord'), sheet('Regelgeschoss', LOAD), sheet('Holzbauteile', 'Ein Anstrich ist nicht vorgesehen.')]),
  [TEMPLATE]: () => buildPdf([sheet('Dachaufbau', 'Brettsperrholz, 30 cm Dämmung')]),
  [GUIDE]: () => buildPdf([sheet('Beispiel-Leitfaden Brandschutz', '5.1 Fluchtwege', ESCAPE)]),
}

export function citedSourceAnswer(path: string, page: { markdown: string; contentHash: string }): Response | null {
  if (/\/page\/sources$/.test(path)) return Response.json({ contentHash: page.contentHash, sources: citationsIn(page.markdown).map(toldOf) })
  if (path === `/api/documents/${MINUTES}/text`) return Response.json({ text: `# Jurysitzung\n\nAnwesend waren alle Mitglieder.\n\n${DECISION}\n`, truncated: false })
  const name = decodeURIComponent(/^\/api\/(?:documents\/([^/]+)\/file|knowledge-base\/documents\/([^/]+))$/.exec(path)?.slice(1).find(Boolean) ?? '')
  const drawn = SHEETS[name]
  return drawn ? new Response(drawn(), { headers: { 'content-type': 'application/pdf' } }) : null
}
