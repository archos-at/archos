import type { DecidePageEdit, PageSaved, PageView } from '@/lib/pages/page-wire'
import type { DocumentHit, SearchResponse } from '@/lib/search/search-wire'
import type { FileItem } from '@/features/documents/file-types'
import { CITED_PAGE, citedSourceAnswer } from './citations'
import { DISCUSSION, annotationAnswer, type StoredDiscussion } from './discussion'

const PROJECT = '6f0f3b3e-2f0a-4f43-9f7e-1d0d2b1c9a01'
const id = (tail: string): string => `00000000-0000-4000-8000-0000000000${tail}`
const href = (tail: string): string => `/app/projects/${PROJECT}/files?doc=${id(tail)}`

const KICKOFF = `Alles, was das Team zum Wohnbau Nord wissen muss. Ansprechperson ist :person[Anna Berger]{user="user_anna"}, das Wettbewerbsergebnis steht in [Jurysitzung vom 4. März](${href('11')}).

::contents

:::callout{tone="warning"}
Der **Fluchtweg im Hof** ist noch nicht freigegeben. Bis dahin keine Ausschreibung der Außenanlagen.
:::

## Was als Nächstes ansteht

- [x] Bebauungsplan prüfen
- [ ] Gespräch mit dem Tragwerksplaner
- [ ] Musterfassade beauftragen

::open-points[Wohnbau Nord]{project="${PROJECT}"}

## Entscheidungen

:::details[Warum Holz-Hybrid und nicht Stahlbeton]
Das Holz-Hybrid-System spart sieben Wochen Rohbauzeit und hält die Spannweiten der Wohnungen.

1. Decken als Holz-Beton-Verbund
2. Kerne in Stahlbeton
:::

::::columns
:::column
### Dafür

- Kürzere Bauzeit
- Leichtere Gründung
:::
:::column
### Dagegen

- Schallschutz braucht einen dickeren Aufbau
- Weniger Bieter
:::
::::

| Bauteil | Aufbau | U-Wert |
| :-- | :-- | --: |
| Außenwand | Holzrahmen, 24 cm Zellulose | 0,14 |
| Dach | Brettsperrholz, 30 cm Dämmung | 0,11 |

:::check
| Anforderung | Soll | Ist | Status |
| --- | --- | --- | --- |
| Fluchtweg | max. 40 m | 38 m | erfüllt |
| Treppenbreite | min. 1,20 m |  | offen |
:::

> Wir bauen kein Haus, wir bauen eine Straße.

Der U-Wert der Wand ist $U = \\frac{1}{R_T}$ und muss unter 0,35 W/m²K liegen.

::file[EG Grundriss 1:100]{href="${href('12')}"}

::page[Besprechung mit dem Bauherrn]{href="${href('13')}"}

$$
U = \\frac{1}{R_{si} + \\sum R_i + R_{se}}
$$
`

const base: PageView = {
  id: id('10'),
  title: 'Wohnbau Nord auf einen Blick',
  filename: 'Wohnbau Nord auf einen Blick.md',
  scope: 'project',
  icon: '🏗️',
  projectId: PROJECT,
  folderId: null,
  markdown: KICKOFF,
  contentHash: 'hash-1',
  standing: 'settled',
  draftVersionId: null,
  agentEdit: null,
  held: [],
  mayEdit: true,
  editedAt: '2026-12-22T09:30:00.000Z',
  editedBy: 'Anna Berger',
  parent: { id: id('14'), title: 'Projekthandbuch', href: href('14'), icon: '📚' },
  siblings: [
    { id: id('10'), title: 'Wohnbau Nord auf einen Blick', href: href('10'), icon: null },
    { id: id('16'), title: 'Bauteilkatalog', href: href('16'), icon: null },
    { id: id('17'), title: 'Ablauf der Ausschreibung', href: href('17'), icon: null },
  ],
  children: [
    { id: id('13'), title: 'Besprechung mit dem Bauherrn', href: href('13'), icon: null },
    { id: id('18'), title: 'Farbkonzept Stiegenhaus', href: href('18'), icon: null },
  ],
  links: [
    { id: id('11'), title: 'Jurysitzung vom 4. März', href: href('11'), icon: null },
    { id: id('12'), title: 'EG Grundriss 1:100', href: href('12'), icon: null },
    { id: id('13'), title: 'Besprechung mit dem Bauherrn', href: href('13'), icon: null },
  ],
  linksCut: false,
  linkedFrom: [
    { id: id('14'), title: 'Projekthandbuch', href: href('14'), icon: '📚' },
    { id: id('15'), title: 'Wochenplan KW 12', href: href('15'), icon: null },
  ],
}

const AGENT_BEFORE = 'Der Rohbau beginnt im Mai.\n\n- Baustelleneinrichtung im April\n- Kran bis September\n'
const AGENT_AFTER = 'Der Rohbau beginnt am **4. Mai**.\n\n- Baustelleneinrichtung im April\n- Kran bis September\n\n:::callout{tone="note"}\nDer Kran steht auf öffentlichem Grund, die Bewilligung läuft bis 30. September.\n:::\n'

const AGENT_EDIT = { versionId: id('51'), beforeVersionId: id('50') }

export const PAGE_FIXTURES = {
  full: base,
  new: { ...base, icon: null, title: 'Unbenannte Seite', filename: 'Unbenannte Seite.md', markdown: '\n', parent: null, siblings: [], children: [], links: [], linksCut: false, linkedFrom: [], editedBy: null, editedAt: null },
  agent: { ...base, title: 'Bauablauf', markdown: AGENT_AFTER, agentEdit: AGENT_EDIT, standing: 'agent_edit', links: [], linksCut: false, linkedFrom: [] },
  agentWritten: { ...base, title: 'Bauablauf', markdown: AGENT_AFTER, agentEdit: { ...AGENT_EDIT, beforeVersionId: null }, standing: 'agent_edit', links: [], linksCut: false, linkedFrom: [] },
  held: { ...base, title: 'Honorar', markdown: 'Das Honorar für die Leistungsphase 5 steht im Vertrag.\n', standing: 'draft', held: [{ kind: 'term', term: 'Honorar' }], links: [], linksCut: false, linkedFrom: [] },
  read: { ...base, mayEdit: false },
  citations: { ...base, title: 'Wand und Fassade', filename: 'Wand und Fassade.md', markdown: CITED_PAGE },
  citationsRead: { ...base, title: 'Wand und Fassade', filename: 'Wand und Fassade.md', markdown: CITED_PAGE, mayEdit: false },
} satisfies Record<string, PageView>
export type PageVariant = keyof typeof PAGE_FIXTURES

const savedOf = ({ id, contentHash, standing, held, draftVersionId, editedAt, editedBy }: PageView): { saved: PageSaved } => ({
  saved: { id, contentHash, standing, held, draftVersionId, editedAt, editedBy },
})

const answers = (path: string, method: string, current: { page: PageView }, body: string): unknown => {
  if (/\/page$/.test(path) && method === 'GET') return { page: current.page }
  if (/\/page$/.test(path)) {
    const { markdown } = JSON.parse(body) as { markdown: string }
    current.page = { ...current.page, markdown, contentHash: `hash-${markdown.length}-${Date.now()}`, standing: 'typing', agentEdit: null, editedAt: new Date().toISOString(), editedBy: base.editedBy }
    return savedOf(current.page)
  }
  if (/\/decision$/.test(path)) {
    const { act } = JSON.parse(body) as DecidePageEdit
    const isUndone = act === 'undo'
    current.page = { ...current.page, markdown: isUndone ? AGENT_BEFORE : AGENT_AFTER, contentHash: `hash-${act}`, standing: isUndone ? 'settled' : 'agent_edit', agentEdit: isUndone ? null : AGENT_EDIT }
    return savedOf(current.page)
  }
  if (/\/members/.test(path)) return { members: [person('user_anna', 'Anna Berger'), person('user_bert', 'Bert Huber'), person('user_clara', 'Clara Winkler')], nextCursor: null }
  if (/\/thumbnail$/.test(path)) return { url: null }
  if (/\/annotations/.test(path)) return { marks: [], issues: OPEN_ISSUES, nextCursor: null }
  if (/\/api\/search/.test(path)) return searchAnswer(body)
  if (/\/page\/arrangement$/.test(path)) {
    current.page = { ...current.page, ...(JSON.parse(body) as Pick<PageView, 'icon'>) }
    return { page: current.page }
  }
  if (method === 'PATCH') return { document: {} }
  if (path === '/api/pages') {
    const { title } = JSON.parse(body) as { title: string }
    return { page: { ...base, id: id('30'), title, filename: `${title}.md`, markdown: '\n', links: [], linksCut: false, linkedFrom: [] } }
  }
  return null
}

const found = (tail: string, name: string, filename: string): DocumentHit => ({
  kind: 'document',
  id: id(tail),
  name,
  filename,
  isPage: filename.endsWith('.md'),
  shelf: 'project',
  projectId: PROJECT,
  projectName: 'Wohnbau Nord',
  folderId: null,
  folderName: null,
  folderPath: '',
  status: 'published',
  contentType: null,
  uploadedAt: '2026-12-01T08:00:00.000Z',
  uploadedBy: null,
  documentType: null,
  title: null,
  planNumber: null,
  planIndex: null,
  planDate: null,
  scale: null,
  documentDate: null,
  pageCount: null,
  pagesNotRead: null,
  superseded: false,
  changedFacts: [],
  municipality: null,
  author: null,
  matchedOn: ['name'],
  passage: null,
})
const FINDABLE = [found('11', 'Jurysitzung vom 4. März', 'Jurysitzung vom 4. März.md'), found('41', 'Grundriss EG', 'Grundriss EG.pdf'), found('42', 'Grundriss 1. OG', 'Grundriss 1. OG.pdf')]

function searchAnswer(body: string): SearchResponse {
  const { text = '' } = JSON.parse(body) as { text?: string }
  const hits = FINDABLE.filter(({ name }) => name.toLowerCase().includes(text.toLowerCase()))
  return {
    scope: { kind: 'office' } as SearchResponse['scope'],
    setAside: {},
    sections: { document: { hits, total: hits.length, totalIsLowerBound: false, nextCursor: null } },
    facets: null,
    withoutDetails: null,
    stillReading: null,
    building: [],
    contentPartial: false,
  }
}

const person = (userId: string, name: string) => ({ userId, name, email: null, profilePictureUrl: null, role: 'project-editor' })

const issue = (number: number, body: string, assigneeName: string | null, dueOn: string | null) => ({
  id: id(`2${number}`),
  projectId: PROJECT,
  number,
  body,
  status: 'open',
  assigneeUserId: assigneeName ? 'user_anna' : null,
  assigneeName,
  dueOn,
  createdBy: 'user_bert',
  createdByName: 'Bert Huber',
  createdAt: '2026-12-01T08:00:00.000Z',
  closedByName: null,
  closedAt: null,
})
const OPEN_ISSUES = [issue(1, 'Rohbaumaß der Türen im 2. OG prüfen', 'Anna Berger', '2027-01-15'), issue(2, 'Entwässerung der Dachterrasse abstimmen', null, null)]

export function stubPageRequests(variant: PageVariant): void {
  const stubbed = window as unknown as { __pageStub?: { page: PageView; discussion: StoredDiscussion } }
  const first = stubbed.__pageStub === undefined
  const current = (stubbed.__pageStub ??= { page: PAGE_FIXTURES[variant], discussion: DISCUSSION })
  current.page = PAGE_FIXTURES[variant]
  if (!first) return
  const real = window.fetch.bind(window)
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), window.location.origin)
    if (/\/versions\/[^/]+\/content$/.test(url.pathname)) return new Response(AGENT_BEFORE)
    const cited = citedSourceAnswer(url.pathname, current.page)
    if (cited) return cited
    const annotated = annotationAnswer(url.pathname, init?.method ?? 'GET', current.discussion, String(init?.body ?? ''))
    if (annotated !== null) return Response.json(annotated)
    const answer = answers(url.pathname, init?.method ?? 'GET', current, String(init?.body ?? ''))
    return answer === null ? real(input, init) : Response.json(answer)
  }
}

export const fileOf = ({ id: documentId, filename, contentHash }: PageView): FileItem => ({
  id: documentId,
  filename,
  displayName: null,
  fileSize: 4_200,
  contentType: 'text/markdown',
  contentHash,
  status: 'completed',
  folderId: null,
  createdAt: '2026-12-01T08:00:00.000Z',
  errorMessage: null,
  summary: null,
  pageCount: null,
  chunkCount: 3,
  contentTypes: ['text'],
  tags: null,
  topics: null,
  capture: null,
  versionCount: 2,
  assignees: [],
})
