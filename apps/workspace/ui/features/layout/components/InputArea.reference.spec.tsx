import { render, screen, waitFor } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { vi, describe, test, expect, beforeEach } from 'vitest'

import { server } from '@/mocks/server'
import { useChatStore } from '@/features/chat/store'
import { SEARCH_FIXTURE_RESPONSE } from '@/app/dev/_fixtures/search'
import type { SearchBody } from '@/lib/search/search-wire'
import { InputArea } from './InputArea'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), message: vi.fn() } }))

vi.mock('@/shared/context', () => ({
  useAppConfig: () => ({
    authRequired: true,
    fileUpload: {
      acceptedTypes: '.pdf,.docx,.txt,.md',
      acceptedMimeTypes: ['application/pdf', 'text/plain', 'text/markdown'],
      maxTotalSizeMB: 100,
      maxFileSize: 100 * 1024 * 1024,
      maxTotalSize: 100 * 1024 * 1024,
      maxFileCount: 10,
    },
  }),
}))

const mockSendMessage = vi.fn()
vi.mock('@/features/chat', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/chat')>()
  return {
    ...actual,
    useWebSocketChat: () => ({
      sendMessage: mockSendMessage,
      isLoading: false,
      respondToInteraction: vi.fn(),
      pendingInteraction: null,
      noteSendIntent: vi.fn(),
    }),
  }
})

const DOCUMENTS = { ...SEARCH_FIXTURE_RESPONSE, sections: { document: SEARCH_FIXTURE_RESPONSE.sections.document } }
const asked: SearchBody[] = []
const [FIRST, SECOND] = DOCUMENTS.sections.document!.hits
const answerWith = (hits: (typeof FIRST)[]) => HttpResponse.json({ ...DOCUMENTS, sections: { document: { ...DOCUMENTS.sections.document, hits, total: hits.length } } })

function answerLate(words: string, hits: (typeof FIRST)[]): () => void {
  let release: () => void = () => undefined
  const held = new Promise<void>((resolve) => (release = resolve))
  server.use(
    http.post('/api/search', async ({ request }) => {
      const body = (await request.json()) as SearchBody
      asked.push(body)
      if (body.text !== words) return answerWith([FIRST])
      await held
      return answerWith(hits)
    })
  )
  return release
}

beforeEach(() => {
  mockSendMessage.mockReset().mockReturnValue(true)
  asked.length = 0
  useChatStore.getState().setComposerSubject(null)
  server.use(
    http.post('/api/search', async ({ request }) => {
      asked.push((await request.json()) as SearchBody)
      return HttpResponse.json(DOCUMENTS)
    })
  )
})

const composer = () => screen.getByLabelText('Chat message input')
const SLOW = { timeout: 8000 }

describe('the composer’s # reference', () => {
  test('a pick writes the document’s name and makes it the message’s subject', async () => {
    const user = userEvent.setup()
    render(<InputArea isAuthenticated connectionMode="sse" />)

    await user.type(composer(), 'Was steht in #Flucht')
    expect(await screen.findByTestId('composer-search-picker', {}, SLOW)).toBeInTheDocument()
    await waitFor(() => expect(asked.at(-1)).toMatchObject({ text: 'Flucht', kinds: ['document'] }), SLOW)

    const hit = DOCUMENTS.sections.document!.hits[0]
    await screen.findByTestId(`palette-search-hit-document-${hit.id}`, {}, SLOW)
    await user.keyboard('{Enter}')

    await waitFor(() => expect(composer()).toHaveValue(`Was steht in „${hit.title ?? hit.name}“ `), SLOW)
    expect(useChatStore.getState().composerSubject).toMatchObject({ resourceType: 'document', resourceId: hit.id, filename: hit.filename, shelf: hit.shelf })
    expect(screen.queryByTestId('composer-search-picker')).not.toBeInTheDocument()
  }, 20_000)

  test('Enter before the answer waits for it, and never takes a hit of the words before', async () => {
    const release = answerLate('Flucht', [SECOND])
    const user = userEvent.setup()
    render(<InputArea isAuthenticated connectionMode="sse" />)

    await user.type(composer(), '#Flu')
    await screen.findByTestId(`palette-search-hit-document-${FIRST.id}`, {}, SLOW)
    await user.type(composer(), 'cht{Enter}')
    expect(composer()).toHaveValue('#Flucht')
    await waitFor(() => expect(asked.at(-1)).toMatchObject({ text: 'Flucht' }), SLOW)
    expect(composer()).toHaveValue('#Flucht')
    release()

    await waitFor(() => expect(composer()).toHaveValue(`„${SECOND.title ?? SECOND.name}“ `), SLOW)
    expect(useChatStore.getState().composerSubject).toMatchObject({ resourceId: SECOND.id })
    expect(mockSendMessage).not.toHaveBeenCalled()
  }, 20_000)

  test('Enter before an answer without a hit sends the message as written', async () => {
    const release = answerLate('Flucht', [])
    const user = userEvent.setup()
    render(<InputArea isAuthenticated connectionMode="sse" />)

    await user.type(composer(), 'Variante #Flucht{Enter}')
    expect(mockSendMessage).not.toHaveBeenCalled()
    release()

    await waitFor(() => expect(mockSendMessage).toHaveBeenCalledWith('Variante #Flucht'), SLOW)
  }, 20_000)

  test('text typed after the held Enter drops it', async () => {
    const release = answerLate('Flucht', [SECOND])
    const user = userEvent.setup()
    render(<InputArea isAuthenticated connectionMode="sse" />)

    await user.type(composer(), '#Flucht{Enter}weg')
    release()
    await waitFor(() => expect(asked.at(-1)).toMatchObject({ text: 'Fluchtweg' }), SLOW)
    await screen.findByTestId(`palette-search-hit-document-${FIRST.id}`, {}, SLOW)
    expect(composer()).toHaveValue('#Fluchtweg')
    expect(mockSendMessage).not.toHaveBeenCalled()
  }, 20_000)

  test('stays shut for a # inside a word', async () => {
    const user = userEvent.setup()
    render(<InputArea isAuthenticated connectionMode="sse" />)
    await user.type(composer(), 'Raum Nr.#3')
    expect(screen.queryByTestId('composer-search-picker')).not.toBeInTheDocument()
  })
})
