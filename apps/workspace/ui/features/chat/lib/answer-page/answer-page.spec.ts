import type { JSONContent } from '@tiptap/core'
import { beforeEach, describe, expect, it } from 'vitest'
import { CARD_PREVIEW_FIXTURES } from '@/features/cards/preview-fixtures'
import { readPageSource } from '@/features/documents/pages/lib/page-source'
import { withInsert } from '@/lib/pages/page-insert'
import type { AnswerCard } from '@/shared/cards/schemas'
import { server } from '@/mocks/server'
import { resetSourcePreviewIndexCache } from '../../components/source-preview/source-preview-index'
import { answerAsPage, answerAsSection } from './answer-page'
import { PLAN_ID, citedDocuments, citedSource, keptAnswer, law, plan, sourceRoutes } from './answer-page.fixtures'

const nodesIn = (node: JSONContent): JSONContent[] => [node, ...(node.content ?? []).flatMap(nodesIn)]
const drawn = (markdown: string): JSONContent[] => readPageSource(markdown).blocks.flatMap(({ content }) => nodesIn(content))
const headings = (markdown: string): string[] => markdown.split('\n').filter((line) => /^#+ /.test(line))
const guardrail = CARD_PREVIEW_FIXTURES.guardrail_check as AnswerCard

const WITH_DIRECTIVES = [
  ':::check[Fluchtweg]',
  '| Anforderung | Soll | Ist | Status |',
  '| --- | --- | --- | --- |',
  '| Länge | max. 40 m | 38 m | erfüllt |',
  ':::',
  '',
  ':::details[Mehr dazu]',
  'Der Hof zählt mit. :recommended',
  ':::',
  '',
  'Klasse :energy-class[A+], Stelle :place[A], Gebäudeklasse :project[building_class].',
].join('\n')

describe('an answer as a page of its own', () => {
  beforeEach(() => {
    resetSourcePreviewIndexCache()
    server.use(...sourceRoutes())
  })

  it('is called after its first heading, which the text then does not repeat', async () => {
    const page = await answerAsPage(keptAnswer({ body: '## Fluchttreppe\n\nSie braucht 1,20 m.\n\n### Podeste\n\nAlle 18 Stufen.' }))
    expect(page).toEqual({ title: 'Fluchttreppe', markdown: 'Sie braucht 1,20 m.\n\n### Podeste\n\nAlle 18 Stufen.' })
  })

  it('is called after the question when it has no heading, and starts with the short answer the chat shows above it', async () => {
    const page = await answerAsPage(keptAnswer({ lead: 'Mindestens 1,20 m.', body: 'Gemessen zwischen den Handläufen.' }))
    expect(page).toEqual({ title: 'Wie breit muss die Fluchttreppe sein?', markdown: 'Mindestens 1,20 m.\n\nGemessen zwischen den Handläufen.' })
  })

  it('shows no directive and no marker, only what they say', async () => {
    const { markdown } = await answerAsPage(keptAnswer({ body: `${WITH_DIRECTIVES}\n\n[[callout]]\n\n[[card:1]]\n\nUnd [[card:2]] mitten im Satz.`, strip: { projectValue: () => 'GK 4' } }))
    expect(markdown).not.toMatch(/:::|\[\[|:[a-z-]+\[|:recommended/)
    expect(markdown).toContain('**Fluchtweg**')
    expect(markdown).toContain('| Länge | max. 40 m | 38 m | erfüllt |')
    expect(markdown).toContain('Klasse A+, Stelle (A), Gebäudeklasse GK 4.')
    expect(drawn(markdown).map(({ type }) => type)).not.toContain('officeBlock')
  })

  it('keeps what a card says where the answer placed it, and below the text what it placed nowhere', async () => {
    const placed = await answerAsPage(keptAnswer({ body: 'Davor.\n\n[[card:1]]\n\nDanach.', cards: [guardrail] }))
    expect(placed.markdown).toMatch(/^Davor\.\n+### Absturzsicherung Dachterrasse\n[^]*Geländerhöhe[^]*\n+Danach\.$/)
    const unplaced = await answerAsPage(keptAnswer({ body: 'Davor.', cards: [undefined, guardrail] }))
    expect(unplaced.markdown).toMatch(/^Davor\.\n\n### Absturzsicherung Dachterrasse\n/)
  })

  it.each(Object.entries(CARD_PREVIEW_FIXTURES))('writes the card %s in blocks every page can draw', async (_type, card) => {
    const { markdown } = await answerAsPage(keptAnswer({ body: 'Davor.\n\n[[card:1]]', cards: [card] }))
    expect(drawn(markdown).map(({ type }) => type)).not.toContain('source')
    expect(markdown).not.toMatch(/\[\[|:::|undefined|\[object/)
  })

  it('keeps the steps of a card counted, and a label with its value in one line', async () => {
    const { surface, guardrail_check } = CARD_PREVIEW_FIXTURES
    const { markdown } = await answerAsPage(keptAnswer({ body: '[[card:1]]\n\n[[card:2]]', cards: [surface, guardrail_check] }))
    expect(markdown).toMatch(/\n1\. \*\*Lage klären\*\*.*\n2\. /)
    expect(markdown).toContain('- **Location**: Roof terrace')
  })

  it('links each source to the document at the cited passage, or to its address on the web', async () => {
    const { markdown } = await answerAsPage(keptAnswer({ body: 'Die Treppe braucht 1,20 m [1], so das Gesetz [2].', documents: citedDocuments(plan, law) }))
    expect(headings(markdown)).toEqual(['## Quellen'])
    expect(markdown).toContain('Die Treppe braucht 1,20 m [1], so das Gesetz [2].')
    const links = drawn(markdown)
    expect(links).toContainEqual({
      type: 'documentLink',
      attrs: { href: `/app/projects/proj-1/files?doc=${PLAN_ID}&page=4&highlight=Die+nutzbare+Breite+betr%C3%A4gt+1%2C20+m.`, label: 'Brandschutzkonzept' },
    })
    expect(links.flatMap(({ marks }) => marks ?? [])).toContainEqual({ type: 'link', attrs: { href: 'https://example.org/bauordnung', title: null } })
  })

  it('takes the place of the list of sources the answer wrote itself', async () => {
    const { markdown } = await answerAsPage(keptAnswer({ body: 'Text [2].\n\n## Quellenverzeichnis\n\n[2] Bauordnung, irgendwo', documents: citedDocuments(law) }))
    expect(headings(markdown)).toEqual(['## Quellenverzeichnis'])
    expect(markdown).not.toContain('irgendwo')
  })

  it('leads to the citation in the chat for a source that lies nowhere else, and stays plain words without a chat to lead to', async () => {
    const documents = citedDocuments(citedSource({ id: 'upload', title: 'Notiz', fileName: 'Notiz.pdf', shelf: 'session', kind: 'project', origin: 'kb', number: 1 }))
    const linked = await answerAsPage(keptAnswer({ documents }))
    const [link] = drawn(linked.markdown).flatMap(({ marks }) => marks ?? [])
    expect(link?.attrs?.href).toMatch(/^\/app\/projects\/proj-1\/chat\?session=chat-1&cite=[\w-]+$/)
    const unsent = await answerAsPage(keptAnswer({ documents, place: { conversationId: null, projectId: 'proj-1' } }))
    expect(unsent.markdown).toMatch(/Notiz/)
    expect(unsent.markdown).not.toContain('](')
  })
})

describe('an answer added to a page', () => {
  beforeEach(() => {
    resetSourcePreviewIndexCache()
    server.use(...sourceRoutes())
  })

  it('stands under a heading made like the title, with its own headings and its sources below that', async () => {
    const section = await answerAsSection(
      keptAnswer({ body: '# Fluchttreppe\n\nText [2].\n\n# Podeste\n\n## Maße\n\n###### Fußnote', documents: citedDocuments(law) })
    )
    expect(section.title).toBe('Fluchttreppe')
    expect(headings(section.markdown)).toEqual(['## Fluchttreppe', '### Podeste', '#### Maße', '###### Fußnote', '### Quellen'])
  })

  it('leaves headings alone that already lie below, and lines of a listing that look like one', async () => {
    const { markdown } = await answerAsSection(keptAnswer({ body: '# Treppen\n\n### Podeste\n\n```sh\n# Kommentar\n```' }))
    expect(headings(markdown)).toEqual(['## Treppen', '### Podeste', '# Kommentar'])
  })

  it('goes in at the end of what the page says', async () => {
    const { markdown } = await answerAsSection(keptAnswer({ body: `${WITH_DIRECTIVES}\n\n[[card:1]]`, cards: [guardrail], documents: citedDocuments(plan) }))
    const page = withInsert('# Protokoll\n\n- Punkt eins\n', { markdown, position: 'end' })
    expect(page).toMatchObject({ ok: true })
    expect(page.ok && page.text).toMatch(/^# Protokoll\n\n- Punkt eins\n\n## Wie breit muss die Fluchttreppe sein\?\n\n/)
  })
})
