import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('@/features/layout/store', () => ({
  useLayoutStore: { getState: () => ({ enabledDataSourceIds: [], availableDataSources: [], setEnabledDataSources: vi.fn() }) },
}))
vi.mock('@/features/documents/discard-session-resources', () => ({ discardSessionDocumentsResources: vi.fn() }))

import { useChatStore } from '@/features/chat/store'
import { composerSubjectFor } from '@/features/chat/lib/composer-subject-side'
import type { ComposerSubject } from '@/features/chat/types'
import type { FileItem } from '../components/project-file-workspace'
import { useFilePreviewStore } from './file-preview-store'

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
