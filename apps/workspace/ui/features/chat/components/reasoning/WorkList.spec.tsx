// @disk-inputs: ../../contracts/wire/v2/**, ../contracts/wire/v2, contracts/wire/v2
import type { ReactElement } from 'react'
import { render as renderPlain, screen, within } from '@/test-utils'
import { I18nProvider } from '@/i18n/context'
import userEvent from '@testing-library/user-event'
import { describe, expect, test, vi } from 'vitest'
import { installLayoutObservers } from '@/test-utils/layout-observers'
import { fakePdfjsRuntime, type FakePdfState } from '@/test-utils/pdfjs-fake'
import {
  filesystemEdgesScene,
  filesystemScene,
  foldScene,
  mockupCitations,
  mockupScene,
  northStarLiveScene,
  northStarScene,
} from '@/test-utils/work-list-scenes'
import { storedSteps } from '@/test-utils/wire-v2-steps'
import { translatorFor } from '@/i18n/namespace'
import { chatCopy } from '@/i18n/namespaces/chat'
import { placedLookIds, workRounds } from '../../lib/work-list'
import { ReasoningFlow } from './ReasoningFlow'
import { planFan } from './flow/flow-layout'
import { buildGraph } from './flow/build-graph'
import { draftPictureUrl, placeFileUrl } from '@/features/knowledge/lib/page-place'
import { workParts, workPartsText } from '../../lib/work-sentence'
import { RoundCalls, draftLooks, placeOfAction } from './WorkList'
import { citedPlaceOf } from '@/features/knowledge/lib/page-place'

const state = vi.hoisted((): FakePdfState => ({
  fail: false,
  pages: [{ items: [] }, { items: [] }],
  destroyed: 0,
}))
vi.mock('@/features/knowledge/lib/pdfjs-runtime', () => fakePdfjsRuntime(state))

const render = (ui: ReactElement) =>
  renderPlain(
    <I18nProvider initialLocale="de" fixedLocale>
      {ui}
    </I18nProvider>
  )

const rounds = (steps: ReturnType<typeof foldScene>) => workRounds(steps)

const NB = '\u00A0'

describe('RoundCalls', () => {
  test('a row is verb, object and result; no time and no bar', () => {
    const restore = installLayoutObservers()
    const [first] = rounds(foldScene(northStarScene()))
    render(<RoundCalls round={first} eager />)
    const items = screen.getAllByTestId('work-row')
    expect(items).toHaveLength(3)
    expect(items[0]).toHaveTextContent(
      'Sucht wörtlich im Projekt„Brandabschnitt“14 Treffer in 3 Dokumenten'
    )
    expect(items[1]).toHaveTextContent('Öffnet 03 Einreichung › Pläne12 Dateien, 2 Ordner')
    expect(screen.queryByTestId('work-bar')).toBeNull()
    expect(document.body).not.toHaveTextContent(/\d,\d s|gleichzeitig/)
    restore()
  })

  test('the look call carries its crop, read off and not measured; the read its pages', () => {
    const restore = installLayoutObservers()
    const second = rounds(foldScene(northStarScene()))[1]
    render(<RoundCalls round={second} eager />)
    const items = screen.getAllByTestId('work-row')
    expect(items[0]).toHaveTextContent('Liest Einreichplan EG, S. 2–3')
    expect(within(items[1]).getByTestId('page-place-button')).toBeInTheDocument()
    expect(items[1]).toHaveTextContent('abgelesen, nicht gemessen')
    restore()
  })

  test('a running row says so in a word', () => {
    const live = rounds(foldScene(northStarLiveScene()))[1]
    render(<RoundCalls round={live} />)
    const running = screen
      .getAllByTestId('work-row')
      .filter((row) => row.dataset.status === 'running')
    expect(running).toHaveLength(2)
    expect(running[0]).toHaveTextContent('läuft')
  })

  test('a failed row says so with a shape and a word, never the error colour', () => {
    const steps = storedSteps([
      {
        id: 'a',
        call_id: 'c',
        kind: 'action',
        verb: 'law',
        round: 1,
        query: 'Wiener Garagengesetz 2008',
        status: 'error',
        elapsed_ms: 300,
      },
    ])
    render(<RoundCalls round={rounds(steps)[0]} />)
    const result = screen.getByTestId('work-row-result')
    expect(result.textContent).toBe('fehlgeschlagen')
    expect(result.querySelector('svg')).not.toBeNull()
    expect(result.querySelector('svg')!.getAttribute('class')).toMatch(/inline-block/)
    expect(result.className).not.toMatch(/text-error|inline-flex|whitespace-nowrap/)
    const note = screen.getByTestId('work-row-failed-note')
    expect(note).toHaveTextContent('die Antwort stützt sich nicht darauf')
    expect(result).not.toContainElement(note)
    expect(screen.getByTestId('work-row')).toHaveTextContent(
      'Sucht im RIS„Wiener Garagengesetz 2008“die Antwort stützt sich nicht darauffehlgeschlagen'
    )
  })

  test('a call stored as running after its turn ended reads as interrupted, not as found', () => {
    const steps = storedSteps([
      {
        id: 'a',
        call_id: 'c',
        kind: 'action',
        verb: 'search',
        round: 1,
        query: 'Fluchtweg',
        status: 'running',
      },
    ]).map((step) => ({ ...step, isComplete: true }))
    render(<RoundCalls round={rounds(steps)[0]} />)
    const row = screen.getByTestId('work-row')
    expect(row.dataset.status).toBe('interrupted')
    expect(screen.getByTestId('work-row-result')).toHaveTextContent('abgebrochen')
  })

  test('a running look holds the crop’s place, so settling does not move the rows below', () => {
    const steps = storedSteps([
      {
        id: 'a',
        call_id: 'c',
        kind: 'action',
        verb: 'look',
        round: 1,
        target: 'Grundriss EG.pdf',
        pages: '2',
        status: 'running',
      },
    ]).map((step) => ({ ...step, isComplete: false }))
    render(<RoundCalls round={rounds(steps)[0]} />)
    const skeleton = screen.getByTestId('work-row-look-skeleton')
    expect(skeleton.style.width).toBe('132px')
    expect(skeleton.style.height).toBe('96px')
  })

  test('a look no call explains is drawn as a look row, not as a second kind of line', () => {
    const steps = storedSteps([
      { id: 'a', call_id: 'c', kind: 'action', verb: 'search', round: 1, query: 'x', status: 'ok' },
      {
        id: 'look:1',
        kind: 'look',
        round: 1,
        document_name: 'Schnitt A-A.pdf',
        page: 3,
        where: 'oben rechts',
      },
    ])
    render(<RoundCalls round={rounds(steps)[0]} />)
    const look = screen.getAllByTestId('work-row').find((row) => row.dataset.verb === 'look')!
    expect(look).toHaveTextContent('Betrachtet Schnitt A-A, S. 3, oben rechts')
    expect(look.textContent).toContain(`S.${NB}3`)
    expect(screen.queryByTestId('look-step-row')).toBeNull()
  })

  test('a filesystem search that could not search everything shows a dashed ring, the word and what it means', () => {
    const [first] = rounds(foldScene(filesystemEdgesScene()))
    render(<RoundCalls round={first} eager />)
    const incomplete = screen
      .getAllByTestId('work-row')
      .filter((row) => row.getAttribute('data-incomplete') === 'true')
    expect(incomplete).toHaveLength(2)
    expect(incomplete[0]).toHaveTextContent(
      'Durchsucht alle Ablagen wörtlich nach „Brandabschnitt“nicht alles durchsucht – es kann weitere Treffer geben3 Treffer in 1 Datei'
    )
    expect(within(incomplete[0]).getByTestId('work-row-note')).toHaveTextContent(
      'nicht alles durchsucht – es kann weitere Treffer geben'
    )
    expect(within(incomplete[1]).getByTestId('work-row-note')).toHaveTextContent('das ist kein Nein')
    expect(screen.queryByTestId('work-row-failed-note')).toBeNull()
  })

  test('only a row whose call returned a card links; a listing or a search for files is no button', () => {
    const [, second] = rounds(foldScene(filesystemScene()))
    const onSelect = vi.fn()
    render(
      <RoundCalls
        round={second}
        linking={{ selection: null, onSelect, carded: new Set(['call:fs4', 'call:fs6']) }}
      />
    )
    const links = screen.getAllByTestId('work-row-link')
    expect(links.map((link) => link.getAttribute('aria-label'))).toEqual([
      `Liest Baubeschreibung, S.${NB}4–6: 3${NB}Stellen`,
      `Durchsucht alle Ablagen wörtlich nach „Fluchtweg“: 3${NB}Treffer in 1${NB}Datei`,
    ])
    const listing = screen.getAllByTestId('work-row').find((row) => row.dataset.verb === 'list')!
    expect(within(listing).queryByRole('button')).toBeNull()
    expect(listing).toHaveTextContent('Öffnet 03 Einreichung › Pläne9 Dateien')
  })

  test('a row with a call id is a button that links; its name is the sentence', async () => {
    const onSelect = vi.fn()
    const [first] = rounds(foldScene(mockupScene()))
    const { rerender } = render(
      <RoundCalls round={first} linking={{ selection: null, onSelect }} />
    )
    const button = screen.getByRole('button', {
      name: `Sucht wörtlich im Projekt: 14${NB}Treffer in 3${NB}Dokumenten – „Brandabschnitt“`,
    })
    expect(button).toHaveAttribute('aria-pressed', 'false')
    await userEvent.click(button)
    expect(onSelect).toHaveBeenCalledWith({ key: 'call:c1', callIds: ['call:c1'] })
    rerender(
      <I18nProvider initialLocale="de" fixedLocale>
        <RoundCalls
          round={first}
          linking={{ selection: { key: 'call:c1', callIds: ['call:c1'] }, onSelect }}
        />
      </I18nProvider>
    )
    expect(screen.getByRole('button', { name: /^Sucht wörtlich/ })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    await userEvent.click(screen.getByRole('button', { name: /^Sucht wörtlich/ }))
    expect(onSelect).toHaveBeenLastCalledWith(null)
  })

  test('a row stored before call ids opens its document; a listing opens nothing', async () => {
    const restore = installLayoutObservers()
    const old = foldScene(northStarScene()).map((step) => ({ ...step, callId: undefined }))
    render(<RoundCalls round={rounds(old)[0]} linking={{ selection: null, onSelect: () => {} }} />)
    const [list] = screen.getAllByTestId('work-row').filter((row) => row.dataset.verb === 'list')
    expect(within(list).queryByRole('button')).toBeNull()
    restore()
    const restoreSecond = installLayoutObservers()
    render(<RoundCalls round={rounds(old)[1]} />)
    await userEvent.click(
      screen.getAllByRole('button', { name: /^Liest Einreichplan EG, S\.\u00A02–3.* – öffnen$/ })[0]
    )
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    restoreSecond()
  })
})

describe('the calls inside the graph', () => {
  const t = translatorFor(chatCopy, 'de')

  test("buildGraph puts each round's calls on its round node, even for a single round", () => {
    const steps = foldScene(northStarScene())
    const graph = buildGraph({ steps, userQuestion: 'Frage?' }, t, planFan(680, 0), [])
    const roundNodes = graph.nodes.filter((node) => node.type === 'round')
    expect(
      roundNodes.map((node) => (node.data as { calls?: { rows: unknown[] } }).calls?.rows.length)
    ).toEqual([3, 2])
    expect(placedLookIds(workRounds(steps)).size).toBe(1)
  })

  test('tapping a row keeps its cards bright and sets the others back; tapping it again clears it', async () => {
    const restore = installLayoutObservers()
    render(
      <ReasoningFlow
        steps={foldScene(mockupScene())}
        userQuestion="Frage?"
        citations={mockupCitations()}
      />
    )
    await userEvent.click(screen.getAllByTestId('work-round-gist')[1]!)
    const read = screen.getAllByTestId('work-row-link').find((row) => /^Liest Einreichplan EG/.test(row.getAttribute('aria-label') ?? ''))!
    await userEvent.click(read)
    const cards = screen
      .getAllByRole('listitem')
      .filter((el) => el.hasAttribute('data-source-card'))
    const linkOf = (name: RegExp) =>
      cards.find((card) => name.test(card.textContent ?? ''))?.dataset.link
    expect(linkOf(/Einreichplan EG/)).toBe('linked')
    expect(linkOf(/Brandschutzkonzept/)).toBe('receded')
    expect(read).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(read)
    expect(linkOf(/Einreichplan EG/)).toBeUndefined()
    restore()
  })

  test('tapping a card opens the step that read it and lights up its row; the other step stays folded', async () => {
    const restore = installLayoutObservers()
    render(
      <ReasoningFlow
        steps={foldScene(mockupScene())}
        userQuestion="Frage?"
        citations={mockupCitations()}
      />
    )
    const concept = screen
      .getAllByRole('listitem')
      .find(
        (el) =>
          el.hasAttribute('data-source-card') && /Brandschutzkonzept/.test(el.textContent ?? '')
      )!
    await userEvent.click(concept)
    expect(screen.getByRole('button', { name: /^Sucht wörtlich/ })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    expect(screen.getAllByTestId('work-round-gist')[1]).toHaveAttribute('aria-expanded', 'false')
    restore()
  })
})

describe('a look at a file of this chat', () => {
  const look = { verb: 'look', status: 'ok', target: '/drafts/Deck.pptx', pages: '1-8' } as const

  test('is named by its file and its slides', () => {
    const t = translatorFor(chatCopy, 'de')
    expect(workPartsText(workParts(t, look))).toBe('Betrachtet Deck.pptx, Folien\u00A01–8')
    expect(workPartsText(workParts(t, { ...look, pages: '3' }))).toBe('Betrachtet Deck.pptx, Folie\u00A03')
  })

  test('shows the slides it saw, from the chat that holds the file, and at most six', () => {
    const place = placeOfAction(look, 'chat-1')
    expect(place).toMatchObject({ document: { id: 'chat-1', name: '/drafts/Deck.pptx', shelf: 'draft' }, page: 1 })
    expect(draftLooks('row', look, place)?.looks.map(({ place }) => place.page)).toEqual([1, 2, 3, 4, 5, 6])
    expect(placeOfAction(look)).toBeNull()
  })
})

describe('a row says which file, whatever its kind', () => {
  const t = translatorFor(chatCopy, 'de')
  const opening = ['read', 'look', 'measure', 'model'] as const

  test.each(['Bericht.docx', 'Raumbuch.xlsx', 'Schnitt.pdf', 'Skizze.png', 'Deck.pptx', 'Lageplan.dxf', 'Haus.ifc'])(
    '%s',
    (target) => {
      for (const verb of opening) {
        for (const status of ['running', 'ok', 'empty', 'error'] as const) {
          expect(workParts(t, { verb, status, target }, { running: status === 'running' }).object).toContain(target.split('.')[0])
        }
      }
    }
  )

  test.each([
    ['Bericht.docx', 'pages'],
    ['Raumbuch.xlsx', 'pages'],
    ['Schnitt.pdf', 'pages'],
    ['Deck.pptx', 'pages'],
    ['Skizze.png', 'picture'],
  ])('a look at the made file %s has its picture', (name, kind) => {
    const place = placeOfAction({ verb: 'look', status: 'ok', target: `/drafts/${name}`, pages: '1' }, 'chat-1')!
    expect(place.document.shelf).toBe('draft')
    expect(kind === 'pages' ? placeFileUrl(place) : draftPictureUrl(place)).toBe(
      `/api/conversations/chat-1/draft/${kind === 'pages' ? 'rendition' : 'download'}?path=${encodeURIComponent(`/drafts/${name}`)}`
    )
  })
})

describe('what a search says', () => {
  const t = translatorFor(chatCopy, 'de')

  test('the words are not said twice when they are the thing found', () => {
    const law = { verb: 'law', status: 'ok', target: 'WBTV 2023', query: 'WBTV 2023' } as const
    expect(workParts(t, law).detail).toBeUndefined()
    expect(workParts(t, { ...law, query: 'Stellplätze' }).detail).toBe('„Stellplätze“')
  })
})

describe('a settled step names what it did', () => {
  test('one call stands as its row, several lead with the first', () => {
    const [round] = rounds(foldScene(mockupScene())).slice(1)
    const { unmount } = render(<RoundCalls round={{ ...round!, rows: round!.rows.slice(0, 1), more: [] }} foldable leads />)
    expect(screen.queryByTestId('work-round-gist')).toBeNull()
    expect(screen.getByTestId('work-row')).toHaveTextContent(/^Liest Einreichplan EG/)
    unmount()
    render(<RoundCalls round={round!} foldable leads />)
    expect(screen.getByTestId('work-round-gist')).toHaveTextContent(/^Liest Einreichplan EG, S\.\s2–3\s· \+1\sweitere$/)
  })
})

describe('placeOfAction', () => {
  test('addresses a stored document by id and a corpus document by name; a folder or an unknown document by nothing', () => {
    expect(
      placeOfAction({ verb: 'read', status: 'ok', target: 'A.pdf', documentId: 'd1', pages: '4' })
    ).toMatchObject({
      document: { id: 'd1', name: 'A.pdf', shelf: 'stored' },
      page: 4,
    })
    expect(
      placeOfAction({
        verb: 'read',
        status: 'ok',
        target: 'OIB 2',
        shelf: 'base',
        pages: 'Pkt. 3.5',
      })
    ).toMatchObject({
      document: { id: null, shelf: 'base' },
      page: 1,
    })
    expect(placeOfAction({ verb: 'list', status: 'ok', target: 'A', documentId: 'd1' })).toBeNull()
    expect(placeOfAction({ verb: 'read', status: 'ok', target: 'A.pdf' })).toBeNull()
  })

  test('keeps a file of this conversation on its session shelf, so it opens in its reader, not the view', () => {
    const place = placeOfAction({ verb: 'read', status: 'ok', target: 'Skizze.pdf', documentId: 'd9', shelf: 'session', pages: '2' })
    expect(place).toMatchObject({ document: { id: 'd9', shelf: 'session' }, page: 2 })
    expect(citedPlaceOf(place!)).toBeNull()
  })
})

describe('a row and its card call one document one thing', () => {
  test('the search the model wrote as „OIB-RL 2, Ausgabe 2023“ reads as the card names it', () => {
    const restore = installLayoutObservers()
    render(
      <ReasoningFlow
        steps={foldScene(mockupScene())}
        userQuestion="Frage?"
        citations={mockupCitations()}
      />
    )
    const rows = screen.getByTestId('reasoning-flow').textContent ?? ''
    expect(rows).toContain('OIB-Richtlinie 2, Ausgabe Mai 2023')
    expect(rows).not.toMatch(/OIB.RL 2, Ausgabe 2023/)
    restore()
  })
})
