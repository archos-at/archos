import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { linkFromPlace, openInPlace, openLinkedDocument, storedDocumentIn } from './open-linked'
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

describe('opening it without leaving the chat', () => {
  const HREF = `/app/office-shelf?doc=${DOC}`
  const rowAnswers = (status: number, body: unknown): void => {
    vi.stubGlobal('fetch', async () => Response.json(body, { status }))
  }

  beforeEach(() => peek.open.mockResolvedValue(true))
  afterEach(() => vi.unstubAllGlobals())

  it('lies over the chat on a phone, where nothing stands beside it', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }))
    await expect(openInPlace(HREF)).resolves.toBe('shown')
    expect(peek.open).toHaveBeenLastCalledWith({ documentId: DOC, source: 'office', presentation: 'modal' })
  })

  it.each([
    ['gone', 'the reader has no such document', 404, {}],
    ['gone', 'the reader may not see it', 403, {}],
    ['elsewhere', 'it is there but cannot be shown here', 200, { document: { id: DOC, filename: 'a.md' } }],
    ['elsewhere', 'nobody can say', 503, {}],
  ])('says %s when %s', async (opened, _when, status, body) => {
    peek.open.mockResolvedValue(false)
    rowAnswers(status, body)
    await expect(openInPlace(HREF)).resolves.toBe(opened)
  })

  it('leaves a link to no document to its own address', async () => {
    peek.open.mockClear()
    await expect(openInPlace('/app/projects/p1')).resolves.toBe('elsewhere')
    expect(peek.open).not.toHaveBeenCalled()
  })
})

describe('following a link from the place one is at', () => {
  const FILES = '/app/projects/p1/files'

  it('keeps the folder that is open there, so going back lands in it', () => {
    expect(linkFromPlace(`${FILES}?doc=${DOC}`, `https://app.example${FILES}?folder=f-1&doc=other&page=3`)).toBe(`${FILES}?doc=${DOC}&folder=f-1`)
  })

  it('leaves a link alone that names its own folder or leads elsewhere, and one followed at the top of the shelf', () => {
    const own = `${FILES}?folder=f-2&doc=${DOC}`
    expect(linkFromPlace(own, `https://app.example${FILES}?folder=f-1`)).toBe(own)
    const elsewhere = `/app/office-shelf?doc=${DOC}`
    expect(linkFromPlace(elsewhere, `https://app.example${FILES}?folder=f-1`)).toBe(elsewhere)
    expect(linkFromPlace(`${FILES}?doc=${DOC}`, `https://app.example${FILES}`)).toBe(`${FILES}?doc=${DOC}`)
  })
})
