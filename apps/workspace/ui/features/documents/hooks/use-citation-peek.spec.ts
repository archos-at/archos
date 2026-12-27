import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act } from '@testing-library/react'
import { renderHook } from '@/test-utils'
import { HttpResponse } from 'msw'
import { server } from '@/mocks/server'
import { useChatStore } from '@/features/chat/store'
import type { ChatMessage, CitationSource, Conversation } from '@/features/chat/types'
import type { FileItem } from '../components/project-file-workspace'
import { useFilePreviewStore } from '../stores/file-preview-store'
import { resetFilePeekBinding } from '../lib/open-file-peek'
import { resetSurfacedDocumentsCache } from './use-surfaced-documents'
import { useCitationPeek } from './use-citation-peek'
import { shelfPost } from '@/test-utils/shelf-handlers'

const cited = (overrides: Partial<CitationSource> = {}): CitationSource => ({
  id: overrides.id ?? 'c1',
  content: 'Plan.pdf, p.1',
  timestamp: new Date(0),
  isCited: true,
  kind: 'project',
  fileName: 'Plan.pdf',
  collection: 'proj_abc',
  page: 1,
  ...overrides,
})

const answer = (overrides: Partial<ChatMessage> = {}): ChatMessage => ({
  id: 'ans-1',
  role: 'assistant',
  messageType: 'agent_response',
  content: 'Die Fluchtweglänge beträgt 34 m.',
  timestamp: new Date(0),
  citations: [cited()],
  ...overrides,
})

const conversation = (messages: ChatMessage[]): Conversation => ({
  id: 'conv-1',
  userId: 'user-1',
  title: 'Test',
  messages,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-01T00:00:00Z'),
})

const row = (id: string, filename: string) => ({
  id,
  filename,
  fileSize: 1024,
  contentType: 'application/pdf',
  status: 'completed',
  folderId: null,
  createdAt: '2026-01-01T00:00:00Z',
  errorMessage: null,
  summary: null,
  pageCount: null,
  chunkCount: null,
  contentTypes: null,
  tags: null,
})

function observe() {
  const asked: string[] = []
  const opened: string[] = []
  server.use(
    shelfPost('project', '/api/documents/by-name', async ({ request }) => {
      const { names } = (await request.json()) as { names: string[] }
      asked.push(...names)
      return HttpResponse.json({
        documents: names.map((name) => row(sameName(name, CONTROL_FILE) ? 'ctrl' : 'p1', name)),
      })
    }),
  )
  const unsubscribe = useFilePreviewStore.subscribe((state) => {
    if (state.file && opened.at(-1) !== state.file.id) opened.push(state.file.id)
  })
  return { asked, opened, unsubscribe }
}

function peekOpened(): Promise<FileItem> {
  return new Promise((resolve) => {
    const open = useFilePreviewStore.getState().file
    if (open) return resolve(open)
    const unsubscribe = useFilePreviewStore.subscribe((state) => {
      if (!state.file) return
      unsubscribe()
      resolve(state.file)
    })
  })
}

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

const CONTROL_FILE = 'Kontrolle.pdf'

async function flushWithControl() {
  const messages = useChatStore.getState().currentConversation?.messages ?? []
  const opened = peekOpened()
  act(() => {
    useChatStore.setState({
      currentConversation: conversation([
        ...messages,
        answer({
          id: 'ans-control',
          citations: [cited({ id: 'c-control', fileName: CONTROL_FILE, content: `${CONTROL_FILE}, p.1` })],
        }),
      ]),
    })
  })
  expect((await opened).id).toBe('ctrl')
}

describe('useCitationPeek', () => {
  beforeEach(() => {
    resetSurfacedDocumentsCache()
    resetFilePeekBinding()
    useFilePreviewStore.setState({
      file: null,
      mode: 'modal',
      hidden: false,
      peekWidth: 320,
      context: {},
    })
    useChatStore.setState({
      currentConversation: conversation([]),
      composerSubject: null,
      projectId: 'proj-1',
    })
    server.use(
      shelfPost('project', '/api/documents/by-name', () => HttpResponse.json({ documents: [row('p1', 'Plan.pdf')] })),
      shelfPost('office_shelf', '/api/documents/by-name', () => HttpResponse.json({ documents: [] })),
    )
  })

  afterEach(() => {
    resetSurfacedDocumentsCache()
    resetFilePeekBinding()
    useFilePreviewStore.setState({ file: null, hidden: false, mode: 'modal', context: {} })
    useChatStore.setState({ currentConversation: null, composerSubject: null })
  })

  it('opens the peek for a finished answer that cites one project file', async () => {
    useChatStore.setState({ currentConversation: conversation([answer()]) })
    const opened = peekOpened()
    renderHook(() => useCitationPeek({ projectId: 'proj-1' }))

    expect((await opened).filename).toBe('Plan.pdf')
    expect(useFilePreviewStore.getState().mode).toBe('peek')
    expect(useChatStore.getState().composerSubject?.filename).toBe('Plan.pdf')
  })

  it('does not peek while the answer is still streaming', async () => {
    const { asked, opened, unsubscribe } = observe()
    useChatStore.setState({
      currentConversation: conversation([answer({ isStreaming: true })]),
    })
    renderHook(() => useCitationPeek({ projectId: 'proj-1' }))
    await flushWithControl()
    unsubscribe()
    expect(asked.map((name) => name.toLowerCase())).toEqual([CONTROL_FILE.toLowerCase()])
    expect(opened).toEqual(['ctrl'])
  })

  it('does not peek when two project files are cited', async () => {
    const { asked, opened, unsubscribe } = observe()
    useChatStore.setState({
      currentConversation: conversation([
        answer({
          citations: [cited(), cited({ id: 'c2', fileName: 'Schnitt.pdf', content: 'Schnitt.pdf, p.1' })],
        }),
      ]),
    })
    renderHook(() => useCitationPeek({ projectId: 'proj-1' }))
    await flushWithControl()
    unsubscribe()
    expect(asked.map((name) => name.toLowerCase())).toEqual([CONTROL_FILE.toLowerCase()])
    expect(opened).toEqual(['ctrl'])
  })

  it('does not peek a baurecht-only answer', async () => {
    const { asked, opened, unsubscribe } = observe()
    useChatStore.setState({
      currentConversation: conversation([
        answer({
          citations: [
            cited({
              kind: 'building_law',
              collection: 'base_corpus',
              fileName: 'oib-rl_2.pdf',
              content: 'oib-rl_2.pdf, p.5',
            }),
          ],
        }),
      ]),
    })
    renderHook(() => useCitationPeek({ projectId: 'proj-1' }))
    await flushWithControl()
    unsubscribe()
    expect(asked.map((name) => name.toLowerCase())).toEqual([CONTROL_FILE.toLowerCase()])
    expect(opened).toEqual(['ctrl'])
  })
})
