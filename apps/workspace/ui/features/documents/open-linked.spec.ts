import { beforeEach, describe, expect, it, vi } from 'vitest'
import { openLinkedDocument, storedDocumentIn } from './open-linked'
import { useFilePreviewStore } from './stores/file-preview-store'

const peek = vi.hoisted(() => ({ open: vi.fn(async (_target: unknown) => true) }))
vi.mock('./lib/open-filed-document', () => ({ openDocumentPeek: peek.open }))

const DOC = '11111111-1111-4111-8111-111111111111'

describe('the document an in-app link names', () => {
  it('lies on the shelf its path says', () => {
    expect(storedDocumentIn(`/app/projects/p%201/files?doc=${DOC}`)).toEqual({ documentId: DOC, source: 'project', projectId: 'p 1' })
    expect(storedDocumentIn(`/app/personal-shelf?doc=${DOC}`)).toEqual({ documentId: DOC, source: 'personal' })
    expect(storedDocumentIn(`/app/office-shelf?doc=${DOC}`)).toEqual({ documentId: DOC, source: 'office' })
    expect(storedDocumentIn('/app/projects/p1')).toBeNull()
  })
})

describe('opening it beside the chat', () => {
  beforeEach(() => {
    peek.open.mockResolvedValue(true)
    useFilePreviewStore.setState({ viewerTarget: null })
  })

  it('lands on the page and the passage the link carries', async () => {
    await expect(openLinkedDocument(`/app/projects/p1/files?doc=${DOC}&page=4&highlight=nutzbare+Breite`)).resolves.toBe(true)
    expect(peek.open).toHaveBeenCalledWith({ documentId: DOC, source: 'project', projectId: 'p1' })
    expect(useFilePreviewStore.getState().viewerTarget).toMatchObject({ fileId: DOC, page: 4, passage: 'nutzbare Breite' })
  })

  it('points at no place when the link carries none', async () => {
    await openLinkedDocument(`/app/office-shelf?doc=${DOC}`)
    expect(useFilePreviewStore.getState().viewerTarget).toBeNull()
  })

  it('answers false for a link to no document and for one that cannot be read', async () => {
    await expect(openLinkedDocument('/app/projects/p1')).resolves.toBe(false)
    peek.open.mockResolvedValue(false)
    await expect(openLinkedDocument(`/app/office-shelf?doc=${DOC}&page=2`)).resolves.toBe(false)
    expect(useFilePreviewStore.getState().viewerTarget).toBeNull()
  })
})
