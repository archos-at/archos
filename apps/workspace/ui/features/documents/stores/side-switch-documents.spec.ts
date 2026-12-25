import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('@/features/layout/store', () => ({
  useLayoutStore: { getState: () => ({ enabledDataSourceIds: [], availableDataSources: [], setEnabledDataSources: vi.fn() }) },
}))
vi.mock('@/features/documents/discard-session-resources', () => ({ discardSessionDocumentsResources: vi.fn() }))

import { useChatStore } from '@/features/chat/store'
import { composerSubjectFor } from '@/features/chat/lib/composer-subject-side'
import type { ComposerSubject, Conversation } from '@/features/chat/types'
import type { FileItem } from '../components/project-file-workspace'
import { createNewConversation } from '@/features/chat/stores/new-conversation'
import { askAboutFile } from '../lib/ask-about-file'
import { useFilePreviewStore } from './file-preview-store'
import { followOpenChat } from './viewer-follows-chat'

const planOfA: FileItem = {
  id: 'doc-a',
  filename: 'Grundriss A.pdf',
  displayName: null,
  fileSize: 12,
  contentType: 'application/pdf',
  status: 'completed',
  folderId: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  errorMessage: null,
  summary: null,
  pageCount: null,
  chunkCount: null,
  contentTypes: null,
  tags: null,
  topics: null,
  capture: null,
}

const aboutPlanOfA: ComposerSubject = { resourceType: 'document', resourceId: 'doc-a', title: 'Grundriss A.pdf', shelf: 'project' }

const onPage = (path: string): void => window.history.pushState(null, '', path)

beforeEach(() => {
  useFilePreviewStore.setState({ file: null, side: undefined, mode: 'modal', hidden: false, keepsSubject: false })
  useChatStore.setState({ currentUserId: 'u1', projectId: null, currentConversation: null, conversations: [], composerSubject: null, composerSubjectSide: undefined })
})
afterEach(() => onPage('/'))

describe('a document of one project never opens beside another project’s chat (#1099)', () => {
  test('the viewer open beside project A’s chat closes when project B’s pages show', () => {
    onPage('/app/projects/pA/chat')
    useFilePreviewStore.getState().open(planOfA, 'peek', { projectId: 'pA' })

    onPage('/app/projects/pB/chat')
    useFilePreviewStore.getState().showOn('pB')

    expect(useFilePreviewStore.getState().file).toBeNull()
  })

  test('the viewer stays open across the pages of its own project, and from the personal shelf into the personal chat', () => {
    onPage('/app/projects/pA/files')
    useFilePreviewStore.getState().open(planOfA, 'peek', { projectId: 'pA' })
    useFilePreviewStore.getState().showOn('pA')
    expect(useFilePreviewStore.getState().file?.id).toBe('doc-a')

    onPage('/app/personal-shelf')
    useFilePreviewStore.getState().open(planOfA, 'peek')
    useFilePreviewStore.getState().showOn(null)
    expect(useFilePreviewStore.getState().file?.id).toBe('doc-a')
  })

  test('a file opened in the Bürobibliothek stays beside the personal chat asked about it, and a project’s file closes on the Bürobibliothek', () => {
    onPage('/app/office-shelf')
    useFilePreviewStore.getState().open(planOfA, 'peek')
    onPage('/app/personal/chat')
    useFilePreviewStore.getState().showOn(null)
    expect(useFilePreviewStore.getState().file?.id).toBe('doc-a')

    onPage('/app/projects/pA/files')
    useFilePreviewStore.getState().open(planOfA, 'peek', { projectId: 'pA' })
    onPage('/app/office-shelf')
    useFilePreviewStore.getState().showOn(undefined)
    expect(useFilePreviewStore.getState().file).toBeNull()
  })

  test('the document project A’s chat asked about is not the subject in project B’s chat, not even for the first render there', () => {
    onPage('/app/projects/pA/chat')
    useChatStore.setState({ projectId: 'pA' })
    useChatStore.getState().setComposerSubject(aboutPlanOfA)

    onPage('/app/projects/pB/chat')
    expect(composerSubjectFor(useChatStore.getState(), 'pB')).toBeNull()
    useChatStore.getState().setProjectId(null)
    useChatStore.getState().enterSide('pB')

    expect(useChatStore.getState().composerSubject).toBeNull()
  })

  test('asking about a file from its project’s Dateien keeps it as the subject in that project’s chat', () => {
    onPage('/app/projects/pB/files')
    useChatStore.getState().setComposerPrefill('', undefined, { ...aboutPlanOfA, resourceId: 'doc-b' })

    onPage('/app/projects/pB/chat')
    useChatStore.getState().enterSide('pB')

    expect(useChatStore.getState().composerSubject?.resourceId).toBe('doc-b')
    expect(composerSubjectFor(useChatStore.getState(), 'pB')?.resourceId).toBe('doc-b')
  })
})

describe('a document opened beside one chat does not stay beside another (KAN-111)', () => {
  const chatOf = (id: string, projectId: string | null, extra: Partial<Conversation> = {}): Conversation => ({
    ...createNewConversation('u1', projectId, null, false),
    id,
    ...extra,
  })
  const shown = (): string | undefined => useFilePreviewStore.getState().file?.id
  let stop = (): void => undefined

  const inChat = (projectId: string | null, more: Conversation[] = []): void => {
    onPage(projectId ? `/app/projects/${projectId}/chat` : '/app/personal/chat')
    const conversations = [chatOf('one', projectId), chatOf('two', projectId), ...more]
    useChatStore.setState({ projectId, conversations, currentConversation: conversations[0]! })
    useFilePreviewStore.getState().open(planOfA, 'peek')
  }

  beforeEach(() => {
    useFilePreviewStore.setState({ handoff: false })
    vi.spyOn(useChatStore.getState(), 'hydrateConversationMessages').mockResolvedValue(undefined)
    stop = followOpenChat()
  })
  afterEach(() => {
    stop()
    vi.restoreAllMocks()
  })

  test.each([['personal', null], ['project', 'pA']])('closes when another %s chat is opened', (_, projectId) => {
    inChat(projectId)
    useChatStore.getState().selectConversation('two')
    expect(useChatStore.getState().currentConversation?.id).toBe('two')
    expect(shown()).toBeUndefined()
  })

  test('closes on a new chat', () => {
    inChat(null)
    useChatStore.getState().startNewSessionDraft()
    expect(shown()).toBeUndefined()
  })

  test('closes when a chat is chosen from an unsent draft', () => {
    inChat(null)
    useChatStore.getState().startNewSessionDraft()
    useFilePreviewStore.getState().open(planOfA, 'peek')
    useChatStore.getState().selectConversation('two')
    expect(shown()).toBeUndefined()
  })

  test('stays while its chat goes on, and when a draft becomes a chat', () => {
    inChat(null)
    useChatStore.getState().selectConversation('one')
    expect(shown()).toBe('doc-a')

    useChatStore.getState().startNewSessionDraft()
    useFilePreviewStore.getState().open(planOfA, 'peek')
    useChatStore.getState().ensureSession()
    expect(shown()).toBe('doc-a')
  })

  test('stays beside the chat that is about it', () => {
    inChat('pA', [chatOf('about', 'pA', { subjectResourceId: 'doc-a' })])
    useChatStore.getState().selectConversation('about')
    expect(shown()).toBe('doc-a')
  })

  test('stays when the person asks about it from Dateien, which starts a new chat', () => {
    inChat('pA')
    onPage('/app/projects/pA/files')
    useFilePreviewStore.getState().open(planOfA, 'modal')
    askAboutFile({ projectId: 'pA', file: planOfA, navigate: onPage })
    expect(useChatStore.getState().currentConversation).toBeNull()
    expect(shown()).toBe('doc-a')
  })
})
