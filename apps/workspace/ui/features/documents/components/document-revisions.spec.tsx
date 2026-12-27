import { describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { screen, waitFor, within } from '@/test-utils'
import { PRODUCT_NAME } from '@/lib/brand'
import {
  clientOf,
  facts,
  fileFixture,
  listing,
  makeVersion,
  ref,
  renderOpen,
  renderSection,
  reviewed,
  reviewer,
  section,
  toggle,
  viewOnly,
} from './document-revisions.fixtures'

describe('DocumentRevisions — the header says where the newest Fassung stands', () => {
  it('gives a plain upload no state word and no track: nobody approved it, the agent answers from it', async () => {
    renderSection({
      viewer: reviewer,
      client: clientOf([makeVersion(1, 'published', { approvedBy: 'user_author', publishedBy: 'user_author' })]),
    })

    expect(await screen.findByTestId('revision-header-label')).toHaveTextContent('Fassung 1')
    expect(screen.queryByTestId('document-lifecycle-state')).toBeNull()
    expect(screen.queryByTestId('document-lifecycle-track')).toBeNull()
    expect(screen.getByTestId('revision-answer')).toHaveTextContent(`${PRODUCT_NAME} antwortet aus dieser Fassung.`)
    const act = screen.getByTestId('revision-header-act')
    expect(act).toHaveTextContent('Hochgeladen von Anna Berger · 01.09.2026, 08:00')
    expect(screen.getByTestId('document-revisions')).not.toHaveTextContent('Veröffentlicht')
  })

  it('tells a model’s copy by its copying and the version answers read, never by approval', async () => {
    const modelCopy = {
      name: 'Haus',
      standing: {
        newest: { at: '2026-09-02T08:00:00.000Z', by: 'Anna Berger' },
        copying: { kind: 'paused', since: '2026-09-03T08:00:00.000Z', by: 'Ben Huber' },
        answers: { kind: 'earlier', at: '2026-09-01T08:00:00.000Z', by: 'Anna Berger', newer: 'reading' },
      },
    } as const
    renderSection({
      viewer: reviewer,
      file: fileFixture({ filename: 'Haus.ifc', modelCopy }),
      client: clientOf([makeVersion(2, 'published'), makeVersion(1, 'superseded')]),
    })

    expect(await screen.findByTestId('revision-model-copy')).toHaveTextContent(/^Letzte Fassung: .+, Anna Berger · Kopieren ausgeschaltet .+, Ben Huber$/)
    expect(screen.getByTestId('revision-answer')).toHaveAttribute('data-answer', 'earlier')
    expect(screen.getByTestId('revision-answer')).toHaveTextContent(/antwortet aus der Fassung von .+, Anna Berger, bis die neue gelesen ist\./)
    expect(screen.queryByTestId('document-lifecycle-state')).toBeNull()
    expect(screen.queryByTestId('document-lifecycle-track')).toBeNull()
    expect(screen.getByTestId('document-revisions')).not.toHaveTextContent('Veröffentlicht')
  })

  it('says of a page who made it and who changed it last, never that it was uploaded', async () => {
    const page = fileFixture({ filename: 'Bemusterung.md', contentType: 'text/markdown', authoredBy: 'user' })
    const { unmount } = renderSection({ viewer: reviewer, file: page, client: clientOf([makeVersion(1, 'published')]) })
    expect(await screen.findByTestId('revision-header-act')).toHaveTextContent('Angelegt von Anna Berger · 01.09.2026')
    unmount()

    await renderOpen({ viewer: reviewer, file: page, client: clientOf([makeVersion(1, 'superseded'), makeVersion(2, 'published')]) })
    const [newest, first] = await screen.findAllByTestId('revision-timeline-row')
    expect(newest).toHaveTextContent('Geändert von Anna Berger')
    expect(first).toHaveTextContent('Angelegt von Anna Berger')
    expect(screen.getByTestId('document-revisions')).not.toHaveTextContent('Hochgeladen')
  })

  it('gives a Fassung that went through review its state and the three stages, named, the current one in ink', async () => {
    renderSection({
      viewer: reviewer,
      client: clientOf([reviewed(1, 'published', { approvedBy: 'user_markus', publishedBy: 'user_markus' })]),
    })

    expect(await screen.findByTestId('document-lifecycle-state')).toHaveTextContent('Veröffentlicht')
    const track = screen.getByTestId('document-lifecycle-track')
    expect([...track.querySelectorAll('[data-stage-label]')].map((label) => label.textContent)).toEqual([
      'Entwurf',
      'In Prüfung',
      'Veröffentlicht',
    ])
    expect(track.querySelector('[data-current]')).toHaveTextContent('Veröffentlicht')
    expect(screen.getByTestId('document-lifecycle-position')).toHaveTextContent('Schritt 3 von 3: Veröffentlicht')
  })

  it('describes the newest Fassung and names the older one the agent still answers from, so header and rows agree', async () => {
    await renderOpen({
      viewer: viewOnly,
      client: clientOf([
        reviewed(1, 'published', { approvedBy: 'user_markus', publishedBy: 'user_markus' }),
        reviewed(2, 'in_review'),
      ]),
    })

    const header = await screen.findByTestId('revision-header')
    expect(within(header).getByTestId('revision-header-label')).toHaveTextContent('Fassung 2')
    expect(within(header).getByTestId('document-lifecycle-state')).toHaveTextContent('In Prüfung')
    expect(within(header).getByTestId('revision-answer')).toHaveTextContent(`${PRODUCT_NAME} antwortet weiter aus Fassung 1.`)
    expect(header).not.toHaveTextContent('aktuell')

    const rows = screen.getAllByTestId('revision-timeline-row')
    expect(within(rows[0]).getByTestId('revision-row-label')).toHaveTextContent('Fassung 2')
    expect(within(rows[0]).queryByTestId('revision-row-current')).toBeNull()
    expect(within(rows[1]).getByTestId('revision-row-label')).toHaveTextContent('Fassung 1')
    expect(within(rows[1]).getByTestId('revision-row-current')).toHaveTextContent('aktuell')
    expect(rows[0]).not.toHaveTextContent('In Prüfung')
    expect(screen.getByTestId('document-revisions')).not.toHaveTextContent('Diese Fassung')
  })

  it('keeps naming the previous upload while a re-upload is still being read, and marks that one current', async () => {
    const upload = { approvedBy: 'user_author', publishedBy: 'user_author' }
    await renderOpen({
      viewer: viewOnly,
      file: fileFixture({ status: 'processing', authoredBy: 'user' }),
      client: clientOf([makeVersion(1, 'superseded', upload), makeVersion(2, 'published', upload)]),
    })

    const header = await screen.findByTestId('revision-header')
    expect(within(header).getByTestId('revision-answer')).toHaveTextContent(`${PRODUCT_NAME} antwortet weiter aus Fassung 1.`)
    const rows = screen.getAllByTestId('revision-timeline-row')
    expect(within(rows[0]).queryByTestId('revision-row-current')).toBeNull()
    expect(within(rows[1]).getByTestId('revision-row-current')).toHaveTextContent('aktuell')
  })

  it('says a first upload answers once it has been read', async () => {
    renderSection({
      viewer: viewOnly,
      file: fileFixture({ status: 'processing' }),
      client: clientOf([makeVersion(1, 'published', { approvedBy: 'user_author', publishedBy: 'user_author' })]),
    })

    expect(await screen.findByTestId('revision-answer')).toHaveTextContent(`${PRODUCT_NAME} antwortet daraus, sobald sie gelesen ist.`)
  })

  it('does not point at a published Fassung when there is none', async () => {
    renderSection({ viewer: viewOnly, client: clientOf([reviewed(1, 'in_review')]) })

    const answerLine = await screen.findByTestId('revision-answer')
    expect(answerLine).toHaveTextContent(`${PRODUCT_NAME} antwortet erst daraus, wenn sie freigegeben ist.`)
    expect(answerLine).not.toHaveTextContent('Fassung 1')
  })

  it('calls a replaced Fassung „Ersetzt", without a green track, and puts the newer one on top', async () => {
    const user = userEvent.setup()
    const onOpenDocument = vi.fn()
    renderSection({
      file: fileFixture({ revision: facts({ supersededBy: ref('doc_2', 'EG_Index_D_2026-09-30.pdf') }) }),
      viewer: reviewer,
      client: clientOf([reviewed(1, 'published', { approvedBy: 'user_markus', publishedBy: 'user_markus' })]),
      onOpenDocument,
    })

    expect(await screen.findByTestId('document-lifecycle-state')).toHaveTextContent('Ersetzt')
    expect(screen.queryByTestId('document-lifecycle-track')).toBeNull()
    expect(screen.getByTestId('revision-answer')).toHaveTextContent(`${PRODUCT_NAME} antwortet aus der neueren Fassung 2`)

    const rows = await screen.findAllByTestId('revision-timeline-row')
    expect(rows[0]).toHaveAttribute('data-kind', 'newer')
    expect(within(rows[0]).getByTestId('revision-row-label')).toHaveTextContent('Fassung 2')
    expect(within(rows[0]).getByTestId('revision-row-tag')).toHaveTextContent('Index D')
    expect(within(rows[0]).getByTestId('revision-row-current')).toHaveTextContent('aktuell')
    expect(within(rows[1]).queryByTestId('revision-row-current')).toBeNull()

    await user.click(within(rows[0]).getByRole('button', { name: 'Öffnen' }))
    expect(onOpenDocument).toHaveBeenCalledWith('doc_2')
  })
})

describe('DocumentRevisions — the next step names a person', () => {
  it('names the people the round was sent to', async () => {
    renderSection({
      viewer: reviewer,
      client: clientOf([reviewed(1, 'in_review')], {}, { reviewerUserIds: ['user_sabine'] }),
    })

    expect(await screen.findByTestId('revision-next-step')).toHaveTextContent('Nächster Schritt: Freigabe durch Sabine Gruber')
  })

  it('names two reviewers with „oder", and more as a count', async () => {
    const { unmount } = renderSection({
      viewer: reviewer,
      client: clientOf([reviewed(1, 'in_review')], {}, { reviewerUserIds: ['user_sabine', 'user_markus'] }),
    })
    expect(await screen.findByTestId('revision-next-step')).toHaveTextContent('Freigabe durch Sabine Gruber oder Markus Feld')
    unmount()

    renderSection({
      viewer: reviewer,
      client: clientOf([reviewed(1, 'in_review')], {}, { reviewerUserIds: ['user_sabine', 'user_markus', 'user_clara'] }),
    })
    expect(await screen.findByTestId('revision-next-step')).toHaveTextContent('Freigabe durch Sabine Gruber oder 2 weitere')
  })

  it('says it is the reader’s own approval when the round was sent to them', async () => {
    renderSection({
      viewer: reviewer,
      client: clientOf([reviewed(1, 'in_review')], {}, { reviewerUserIds: ['user_reviewer'] }),
    })

    expect(await screen.findByTestId('revision-next-step')).toHaveTextContent('Nächster Schritt: Ihre Freigabe')
  })

  it('sends changes back to whoever submitted, by name', async () => {
    renderSection({
      viewer: viewOnly,
      client: clientOf([reviewed(1, 'published'), reviewed(2, 'changes_requested', { reviewedBy: 'user_clara' })]),
    })

    expect(await screen.findByTestId('revision-next-step')).toHaveTextContent(
      'Nächster Schritt: Überarbeitung durch Anna Berger',
    )
  })

  it('takes names from the assignees and the reviewer candidates too', async () => {
    renderSection({
      viewer: viewOnly,
      names: { user_lena: 'Lena Wolf' },
      client: clientOf([reviewed(1, 'in_review', { submittedBy: 'user_lena' })], {}, { people: [], reviewerUserIds: [] }),
    })
    await userEvent.click(await toggle())

    expect(await screen.findByTestId('revision-timeline-row')).toHaveTextContent('Eingereicht von Lena Wolf')
  })

  it('says „ein Teammitglied" only when the name is truly unknown, and never „jemand"', async () => {
    await renderOpen({
      viewer: viewOnly,
      client: clientOf([reviewed(1, 'in_review', { submittedBy: 'user_ghost' })], {}, { reviewerUserIds: ['user_phantom'] }),
    })

    expect(screen.getByTestId('revision-next-step')).toHaveTextContent('Nächster Schritt: Freigabe durch ein Teammitglied')
    expect(screen.getByTestId('revision-timeline-row')).toHaveTextContent('Eingereicht von einem Teammitglied')
    const all = screen.getByTestId('document-revisions')
    expect(all).not.toHaveTextContent(/jemand/i)
    expect(all).not.toHaveTextContent('user_')
  })
})

describe('DocumentRevisions — shut at rest, open when it is the reader’s turn', () => {
  it('opens itself on an older Fassung, so the newer one is the first row read', async () => {
    renderSection({ file: fileFixture({ revision: facts({ supersededBy: ref('doc_2', 'Grundriss_D.pdf') }) }) })

    expect(await toggle()).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getAllByTestId('revision-timeline-row')[0]).toHaveAttribute('data-kind', 'newer')
  })

  it.each([
    ['draft', 'false'],
    ['in_review', 'true'],
  ] as const)('of a page in the state %s: open %s, for its draft is published by itself', async (state, isOpen) => {
    const page = fileFixture({ filename: 'Bemusterung.md', contentType: 'text/markdown', authoredBy: 'user' })
    renderSection({ viewer: reviewer, file: page, client: clientOf([makeVersion(1, 'published'), makeVersion(2, state)]) })
    await screen.findByTestId('revision-header-label')
    expect(await toggle()).toHaveAttribute('aria-expanded', isOpen)
  })
})

describe('DocumentRevisions — controls only where the surface resolved permissions', () => {
  it('names the Fassung of a plain upload on a surface without permissions, with no review controls', async () => {
    renderSection({ client: clientOf([makeVersion(1, 'published')]) })

    expect(await screen.findByTestId('revision-header-label')).toHaveTextContent('Fassung 1')
    expect(screen.queryByTestId('document-review-controls')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Freigeben' })).toBeNull()
  })

  it('shows the timeline and the suggestion, and no review controls, without a viewer', async () => {
    const client = clientOf([makeVersion(1, 'superseded'), reviewed(2, 'in_review')])
    renderSection({
      file: fileFixture({
        versionCount: 2,
        revision: facts({
          supersedes: [ref('doc_0', 'Grundriss_B.pdf')],
          history: [{ id: 'doc_0', filename: 'Grundriss_B.pdf', createdAt: '2026-07-01T00:00:00.000Z', changeSummary: null }],
          suggestion: { of: ref('doc_9', 'Grundriss_A.pdf'), confidence: 0.8, reason: '', basis: 'name' },
        }),
      }),
      client,
    })

    await waitFor(() => expect(screen.getAllByTestId('revision-timeline-row')).toHaveLength(3))
    expect(screen.getByTestId('revision-suggestion')).toBeInTheDocument()
    expect(screen.queryByTestId('document-review-controls')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Freigeben' })).toBeNull()
    expect(screen.queryByTestId('document-lifecycle-archive')).toBeNull()
  })

  it('offers no decision to a reader who only holds project:view', async () => {
    renderSection({ viewer: viewOnly, client: clientOf([reviewed(1, 'in_review')]) })

    await screen.findByTestId('document-lifecycle-state')
    expect(screen.queryByTestId('document-review-controls')).toBeNull()
    expect(screen.queryByTestId('revision-approve-explain')).toBeNull()
  })
})

describe('DocumentRevisions — versions of a model that came by themselves', () => {
  const copied = (number: number, time: string, createdBy = 'user_author') =>
    makeVersion(number, number === 3 ? 'published' : 'superseded', { createdBy, createdAt: `2026-09-01T${time}:09.000Z`, copiedAt: `2026-09-01T${time}:00.000Z` })
  const versions = [copied(1, '13:16'), copied(2, '13:20', 'user_sabine'), copied(3, '13:22', 'user_nobody')]
  const model = fileFixture({ filename: 'Haus_v29.ifc', contentType: 'application/x-step', contentHash: 'sha256:c' })

  it('names no uploader but whose Archicad each came from and when, and no number out of the file name', async () => {
    await renderOpen({ file: model, viewer: viewOnly, client: clientOf(versions) })
    expect(screen.getAllByTestId('revision-row-act').map((act) => act.textContent?.replaceAll('\u00a0', ' '))).toEqual([
      'Automatisch aus Archicad kopiert · 01.09.2026, 13:22',
      'Automatisch aus Archicad kopiert, am Rechner von Sabine Gruber · 01.09.2026, 13:20',
      'Automatisch aus Archicad kopiert, am Rechner von Anna Berger · 01.09.2026, 13:16',
    ])
    expect(screen.queryByTestId('revision-row-tag')).toBeNull()
  })

  it('calls the newest one current as soon as the building is read, whatever its text still waits for', async () => {
    await renderOpen({ file: { ...model, status: 'processing', inFlight: { stage: 'model-read' } }, viewer: viewOnly, client: clientOf(versions) })
    const [newest] = screen.getAllByTestId('revision-timeline-row')
    expect(within(newest).getByTestId('revision-row-current')).toHaveTextContent('aktuell')
    expect(screen.getByTestId('revision-answer')).toHaveTextContent(`${PRODUCT_NAME} antwortet aus dieser Fassung.`)
  })

  it('lists a version that comes while the section is open', async () => {
    let listed = versions.slice(0, 2)
    const client = clientOf([], { listVersions: () => Promise.resolve(listing(listed)) })
    const { rerender } = await renderOpen({ file: model, viewer: viewOnly, client })
    listed = versions
    rerender(section({ file: { ...model, contentHash: 'sha256:d' }, viewer: viewOnly, client }))
    await waitFor(() => expect(screen.getByTestId('revision-header-label')).toHaveTextContent('3'))
  })
})
