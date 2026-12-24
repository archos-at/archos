import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createdPage, pageRoute } from '@/features/documents/hooks/new-page.fixtures'
import { pageId, rememberPages, searchRoute } from '@/features/documents/pages/page-choices.fixtures'
import { useOfferNewPageInProject } from '@/hooks/use-new-page-offer'
import { PHONE_QUERY } from '@/hooks/phone-on-its-side'
import { I18nProvider } from '@/i18n'
import type { CreatePageRequest, EditPageRequest } from '@/lib/pages/page-wire'
import { server } from '@/mocks/server'
import { render, screen, waitFor } from '@/test-utils'
import { resetConversationsOnServer } from '../conversation-on-server'
import { citedDocuments, law, plan, sourceRoutes } from '../lib/answer-page/answer-page.fixtures'
import { resetKeptAnswers } from '../stores/kept-answers-store'
import { useChatStore } from '../store'
import { AnswerActions, type AnswerActionsProps } from './AnswerActions'
import { resetSourcePreviewIndexCache } from './source-preview/source-preview-index'

type Told = [message: string, options?: { action?: { label: string; onClick: () => void } }]
const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }))
vi.mock('sonner', () => ({ toast }))
vi.mock('@/adapters/auth/use-auth', () => ({ useAuth: () => ({ user: { id: 'reader-1' }, organizationId: 'org-1' }) }))
const openLinkedDocument = vi.hoisted(() => vi.fn(async (_href: string) => true))
vi.mock('@/features/documents/open-linked', async (load) => ({ ...(await load<object>()), openLinkedDocument }))

const OWN_PAGE = '99999999-1111-4111-8111-111111111111'
const PROTOCOL = pageId(1)
const newPage = { creating: false, create: async () => true }

function Workspace({ mayWrite = true, ...props }: Partial<AnswerActionsProps> & { mayWrite?: boolean }) {
  const { projectId = 'proj-1', content = 'Sie braucht 1,20 m.' } = props
  useOfferNewPageInProject(mayWrite ? newPage : null, projectId)
  return (
    <I18nProvider initialLocale="de" fixedLocale>
      <AnswerActions content={content} body={content} documents={[]} conversationId="chat-1" messageId="answer-1" {...props} projectId={projectId} />
    </I18nProvider>
  )
}

function workspace(refusal?: { status: number; body: object }) {
  const created: CreatePageRequest[] = []
  const edits: { id: string; edit: EditPageRequest }[] = []
  server.use(
    ...sourceRoutes(),
    searchRoute(() => []).handler,
    http.post('/api/pages', async ({ request }) => {
      const wanted = (await request.json()) as CreatePageRequest
      created.push(wanted)
      if (refusal) return HttpResponse.json(refusal.body, { status: refusal.status })
      const { title, projectId = null, scope = 'project' } = wanted
      return HttpResponse.json({ page: createdPage({ id: OWN_PAGE, title, projectId, scope }) }, { status: 201 })
    }),
    http.patch('/api/documents/:id/page', async ({ request, params }) => {
      edits.push({ id: String(params.id), edit: (await request.json()) as EditPageRequest })
      if (refusal) return HttpResponse.json(refusal.body, { status: refusal.status })
      return HttpResponse.json({ saved: { id: params.id, contentHash: 'h2', standing: 'settled', held: [], draftVersionId: null, editedAt: null, editedBy: null } })
    })
  )
  return { created, edits, user: userEvent.setup() }
}

const told = (kind: typeof toast.success) => kind.mock.calls.at(-1) as Told | undefined

beforeEach(() => {
  vi.clearAllMocks()
  window.localStorage.clear()
  resetKeptAnswers()
  resetConversationsOnServer()
  resetSourcePreviewIndexCache()
  const said = (id: string, role: 'user' | 'assistant', content: string) => ({ id, role, content, timestamp: new Date('2026-12-23T08:00:00Z') })
  const chat = { id: 'chat-1', userId: 'reader-1', projectId: 'proj-1', title: 'Treppen', createdAt: new Date(), updatedAt: new Date() }
  useChatStore.setState({ currentConversation: { ...chat, messages: [said('question-1', 'user', 'Wie breit muss die Fluchttreppe sein?'), said('answer-1', 'assistant', 'Sie braucht 1,20 m.')] } })
})
afterEach(() => vi.restoreAllMocks())

describe('saving an answer as a page', () => {
  it('makes it in the files of the project the chat is in, in one press, and offers to open it', async () => {
    const { created, user } = workspace()
    render(<Workspace lead="Mindestens 1,20 m." content="Laut Konzept [1], laut Gesetz [2]." documents={citedDocuments(plan, law)} />)
    await user.click(screen.getByRole('button', { name: 'Als Seite speichern' }))
    await waitFor(() => expect(told(toast.success)?.[0]).toBe('Als Seite gespeichert'))
    expect(created).toEqual([{ projectId: 'proj-1', title: 'Wie breit muss die Fluchttreppe sein?', folderId: null, markdown: expect.stringMatching(/^Mindestens 1,20 m\.\n\nLaut Konzept :cite\[.*\]\{document=.*\}, laut Gesetz :cite\[.*\]\{url=.*\}\.$/) }])
    expect(told(toast.success)?.[1]?.action?.label).toBe('Öffnen')
    told(toast.success)?.[1]?.action?.onClick()
    await waitFor(() => expect(openLinkedDocument).toHaveBeenCalledWith(`/app/projects/proj-1/files?doc=${OWN_PAGE}`))
  })

  it('makes it among the person’s own files in a personal chat', async () => {
    const { created, user } = workspace()
    render(<Workspace projectId={null} mayWrite={false} />)
    await user.click(screen.getByTestId('answer-page-save'))
    await waitFor(() => expect(created).toEqual([{ scope: 'personal', title: 'Wie breit muss die Fluchttreppe sein?', folderId: null, markdown: 'Sie braucht 1,20 m.' }]))
  })

  it('makes no second page of the same answer: the button then opens the first, in the same box', async () => {
    const { user } = workspace()
    const { asked: created, handler, release } = pageRoute({ held: true })
    server.use(handler)
    const { unmount } = render(<Workspace />)
    const savePage = screen.getByTestId('answer-page-save')
    const box = savePage.className
    await user.dblClick(savePage)
    release()
    const openPage = await screen.findByRole('button', { name: 'Gespeicherte Seite öffnen' })
    expect(openPage).toBe(savePage)
    expect(openPage).toHaveFocus()
    expect(openPage).toHaveTextContent(/^$/)
    await waitFor(() => expect(openPage.className).toBe(box))
    expect(openLinkedDocument).not.toHaveBeenCalled()
    unmount()
    render(<Workspace />)
    await user.click(screen.getByRole('button', { name: 'Gespeicherte Seite öffnen' }))
    await waitFor(() => expect(openLinkedDocument).toHaveBeenCalledTimes(1))
    await user.click(screen.getByTestId('answer-page-more'))
    expect((await screen.findAllByRole('menuitem')).map(({ textContent }) => textContent)).toEqual(['Gespeicherte Seite öffnen', 'Zu Seite hinzufügen …'])
    expect(created).toHaveLength(1)
  })

  it('can be saved again once the first page is gone', async () => {
    const { created, user } = workspace()
    server.use(http.get(`/api/documents/${OWN_PAGE}/page`, () => HttpResponse.json({ error: 'gone', code: 'NOT_FOUND' }, { status: 404 })))
    render(<Workspace />)
    await user.click(screen.getByTestId('answer-page-save'))
    openLinkedDocument.mockResolvedValueOnce(false)
    await user.click(await screen.findByRole('button', { name: 'Gespeicherte Seite öffnen' }))
    await user.click(await screen.findByRole('button', { name: 'Als Seite speichern' }))
    expect(told(toast.error)?.[0]).toBe('Diese Seite gibt es nicht mehr.')
    await waitFor(() => expect(created).toHaveLength(2))
  })

  it('is not offered where the person may not write, while adding to a page still is', async () => {
    const { user } = workspace()
    render(<Workspace mayWrite={false} />)
    expect(screen.queryByTestId('answer-page-save')).toBeNull()
    expect(screen.queryByTestId('answer-page-more')).toBeNull()
    const add = screen.getByRole('button', { name: 'Zu Seite hinzufügen …' })
    await user.click(add)
    await waitFor(() => expect(screen.getByTestId('page-picker-search')).toHaveFocus())
    await user.keyboard('{Escape}')
    await waitFor(() => expect(add).toHaveFocus())
    await user.click(add)
    expect(await screen.findByTestId('answer-page-picker')).toBeInTheDocument()
    await user.click(add)
    await waitFor(() => expect(screen.queryByTestId('answer-page-picker')).toBeNull())
  })

  it('leaves the focus where the person went instead of picking a page', async () => {
    const { user } = workspace()
    render(<Workspace mayWrite={false} />)
    const elsewhere = document.body.appendChild(document.createElement('input'))
    await user.click(screen.getByTestId('answer-page-add'))
    await waitFor(() => expect(screen.getByTestId('page-picker-search')).toHaveFocus())
    await user.click(elsewhere)
    await waitFor(() => expect(screen.queryByTestId('answer-page-picker')).toBeNull())
    expect(elsewhere).toHaveFocus()
    elsewhere.remove()
  })

  it('is not offered before there is an answer', () => {
    render(<Workspace content=" " />)
    expect(screen.queryByTestId('answer-page-save')).toBeNull()
    expect(screen.queryByTestId('answer-page-add')).toBeNull()
  })

  it.each([
    [{ status: 403, body: { error: 'no', code: 'FORBIDDEN' } }, 'Hier dürfen Sie keine Seiten anlegen.'],
    [{ status: 422, body: { error: 'no', code: 'UPLOAD_SCREENED' } }, 'Ihr Büro hält Dateien mit dem Namen „Wie breit muss die Fluchttreppe sein?“ zurück. Fügen Sie die Antwort zu einer Seite mit einem anderen Titel hinzu.'],
    [{ status: 500, body: {} }, 'Die Seite konnte nicht angelegt werden. Versuchen Sie es noch einmal.'],
  ])('says why no page was made, and can be tried again (%#)', async (refusal, words) => {
    const { user } = workspace(refusal)
    render(<Workspace />)
    await user.click(screen.getByTestId('answer-page-save'))
    await waitFor(() => expect(told(toast.error)?.[0]).toBe(words))
    expect(screen.getByRole('button', { name: 'Als Seite speichern' })).toBeEnabled()
  })
})

describe('adding an answer to a page', () => {
  const pickFirst = async (user: ReturnType<typeof userEvent.setup>) => {
    screen.getByTestId('answer-page-more').focus()
    await user.keyboard('{Enter}')
    await user.click(await screen.findByTestId('answer-page-add'))
    await waitFor(() => expect(screen.getByTestId('page-picker-search')).toHaveFocus())
    await user.keyboard('{Enter}')
  }

  beforeEach(() => rememberPages([1, 'Protokoll'], [2, 'Bauphysik']))

  it('puts it at the end of the picked page under its own heading, returns the focus and leads to what was added', async () => {
    const { edits, user } = workspace()
    render(<Workspace content={'# Fluchttreppe\n\nSie braucht 1,20 m.\n\n## Podeste'} />)
    await pickFirst(user)
    await waitFor(() => expect(told(toast.success)?.[0]).toBe('Zu „Protokoll“ hinzugefügt'))
    expect(edits).toEqual([{ id: PROTOCOL, edit: { insert: [{ position: 'end', markdown: '## Fluchttreppe\n\nSie braucht 1,20 m.\n\n### Podeste' }] } }])
    expect(screen.getByTestId('answer-page-more')).toHaveFocus()
    told(toast.success)?.[1]?.action?.onClick()
    await waitFor(() => expect(openLinkedDocument).toHaveBeenCalledWith(`/app/projects/proj-1/files?doc=${PROTOCOL}&highlight=Fluchttreppe`))
  })

  it('does not add it to the same page twice', async () => {
    const { edits, user } = workspace()
    render(<Workspace />)
    await pickFirst(user)
    await waitFor(() => expect(edits).toHaveLength(1))
    await waitFor(() => expect(toast.success).toHaveBeenCalled())
    await pickFirst(user)
    expect((toast.mock.calls.at(-1) as Told)[0]).toBe('Diese Antwort steht schon auf „Protokoll“')
    expect(edits).toHaveLength(1)
  })

  it.each([
    [409, 'in-review', '„Protokoll“ ist in Prüfung. Nach der Prüfung können Sie wieder etwas hinzufügen.'],
    [409, 'open-draft', 'An „Protokoll“ schreibt gerade jemand anderes. Sobald dieser Entwurf fertig ist, können Sie etwas hinzufügen.'],
    [409, 'archived', '„Protokoll“ ist archiviert. Holen Sie die Seite zurück, bevor Sie etwas hinzufügen.'],
    [409, 'held', 'Ihr Büro hält „Protokoll“ zurück, bis die Seite geprüft ist.'],
    [409, 'busy', '„Protokoll“ wird gerade geändert. Versuchen Sie es gleich noch einmal.'],
    [422, 'page_left_open', 'Auf „Protokoll“ ist der letzte Baustein nicht abgeschlossen. Öffnen Sie die Seite und schließen Sie ihn ab.'],
    [403, null, '„Protokoll“ dürfen Sie lesen, aber nicht ändern.'],
    [404, null, '„Protokoll“ gibt es nicht mehr, oder Sie haben keinen Zugriff darauf.'],
    [500, null, 'Die Antwort konnte nicht zu „Protokoll“ hinzugefügt werden. Versuchen Sie es noch einmal.'],
  ])('says what stands in the way (%i %s)', async (status, reason, words) => {
    const { user } = workspace({ status, body: { error: 'no', code: 'REFUSED', ...(reason && { details: { reason } }) } })
    render(<Workspace />)
    await pickFirst(user)
    await waitFor(() => expect(told(toast.error)?.[0]).toBe(words))
    expect(Boolean(told(toast.error)?.[1]?.action)).toBe(status !== 404 && status !== 500)
    expect(toast.success).not.toHaveBeenCalled()
  })
})

describe('on a phone', () => {
  it('has both in the menu for more, and gives the focus back to it', async () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query) => ({ matches: query === PHONE_QUERY, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as unknown as MediaQueryList
    )
    rememberPages([1, 'Protokoll'])
    const { user } = workspace()
    render(<Workspace />)
    expect(screen.queryByTestId('answer-page-save')).toBeNull()
    await user.click(screen.getByTestId('answer-more'))
    expect((await screen.findAllByRole('menuitem')).map(({ textContent }) => textContent)).toEqual(['Als Seite speichern', 'Zu Seite hinzufügen …'])
    await user.click(screen.getByTestId('answer-page-add'))
    await screen.findByText('Protokoll')
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.getByTestId('answer-more')).toHaveFocus())
  })
})
