import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useChatStore } from '@/features/chat/store'
import type { FileItem } from '../components/project-file-workspace'
import { useFilePreviewStore } from '../stores/file-preview-store'
import { resetFilePeekBinding } from './open-file-peek'
import {
  clearReviewParams,
  hrefWithParams,
  isPersonalChatPath,
  isProjectChatPath,
  readDocumentBack,
  readReviewParams,
  openReviewAt,
  reviewFilesHref,
  reviewHrefAt,
  setReviewParams,
  showDocumentBeside,
  withBack,
  withReviewBack,
} from './open-review'

const DOC = '00000000-0000-4000-8000-0000000000d1'
const CHAT = { pathname: '/app/projects/p1/chat', search: '?session=s1', hash: '#message-m1' }

const ROW = {
  id: DOC,
  filename: 'Grundriss EG.pdf',
  displayName: null,
  status: 'completed',
  contentType: 'application/pdf',
  fileSize: 2048,
  createdAt: '2026-10-01T00:00:00.000Z',
}

function answerWith(body: unknown, ok = true): void {
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok, json: () => Promise.resolve(body) } as Response)))
}

beforeEach(() => {
  resetFilePeekBinding()
  useFilePreviewStore.setState({ file: null, mode: 'modal', hidden: false, context: {} })
  useChatStore.setState({ composerSubject: null })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('the review link', () => {
  it('puts review and mark on the chat url and keeps the session and the anchor', () => {
    expect(reviewHrefAt(CHAT, { documentId: DOC, annotationId: 'ann-7' })).toBe(
      '/app/projects/p1/chat?session=s1&review=1&mark=ann-7#message-m1'
    )
  })

  it('never carries doc on the chat, where doc is an ask', () => {
    expect(reviewHrefAt(CHAT, { documentId: DOC, annotationId: 'ann-7' })).not.toContain('doc=')
  })

  it('opens the review at its start when no mark is named, dropping a stale one', () => {
    const href = reviewHrefAt({ ...CHAT, search: '?session=s1&mark=old' }, { documentId: DOC })
    expect(href).toBe('/app/projects/p1/chat?session=s1&review=1#message-m1')
  })

  it('names the document on the Dateien link, whose page has to be told which file', () => {
    expect(reviewFilesHref('p1', { documentId: DOC, annotationId: 'ann-7' })).toBe(
      `/app/projects/p1/files?doc=${DOC}&review=1&mark=ann-7`
    )
  })

  it('knows the project chat from the other routes', () => {
    expect(isProjectChatPath('/app/projects/p1/chat')).toBe(true)
    expect(isProjectChatPath('/app/projects/p1/files')).toBe(false)
    expect(isProjectChatPath('/app/platform/cards')).toBe(false)
    expect(isPersonalChatPath('/app/personal/chat')).toBe(true)
    expect(isPersonalChatPath('/app/personal/memory')).toBe(false)
  })
})

describe('the review in the url', () => {
  it('reads the document, the mark and the armed tool', () => {
    expect(readReviewParams(new URLSearchParams(`doc=${DOC}&review=1&mark=ann-7&tool=point`))).toEqual({
      documentId: DOC,
      open: true,
      annotationId: 'ann-7',
      tool: 'point',
      spot: null,
      back: null,
      changes: false,
    })
  })

  it('reads the change list a new Fassung’s inbox row asks for, and drops it once the review takes a mark', () => {
    expect(readReviewParams(new URLSearchParams(`doc=${DOC}&review=1&changes=1`)).changes).toBe(true)
    expect(readReviewParams(new URLSearchParams(`doc=${DOC}&changes=1`)).changes).toBe(false)
    const params = setReviewParams(new URLSearchParams(`doc=${DOC}&review=1&changes=1`), { documentId: DOC, annotationId: 'ann-2' }, { withDocument: false })
    expect(params.toString()).toBe(`doc=${DOC}&review=1&mark=ann-2`)
    expect(clearReviewParams(new URLSearchParams(`doc=${DOC}&review=1&changes=1`)).toString()).toBe(`doc=${DOC}`)
  })

  it('reads a spot on a page, and nothing from one off the page', () => {
    expect(readReviewParams(new URLSearchParams(`doc=${DOC}&review=1&spot=2:0.2500:0.7500`)).spot).toEqual({ page: 2, x: 0.25, y: 0.75 })
    expect(readReviewParams(new URLSearchParams(`doc=${DOC}&review=1&spot=2:1.4:0.5`)).spot).toBeNull()
    expect(readReviewParams(new URLSearchParams(`doc=${DOC}&review=1&spot=0:0.5:0.5`)).spot).toBeNull()
    expect(readReviewParams(new URLSearchParams(`doc=${DOC}&spot=2:0.5:0.5`)).spot).toBeNull()
  })

  it('opens nothing from a mark or a tool without review, and arms no tool it does not know', () => {
    expect(readReviewParams(new URLSearchParams('mark=ann-7&tool=point'))).toMatchObject({
      open: false,
      annotationId: null,
      tool: null,
    })
    expect(readReviewParams(new URLSearchParams('review=1&tool=delete')).tool).toBeNull()
    expect(readReviewParams(null).open).toBe(false)
  })

  it('arms a tool on the Dateien link, and drops a stale one on the chat', () => {
    expect(reviewFilesHref('p1', { documentId: DOC, tool: 'point' })).toBe(`/app/projects/p1/files?doc=${DOC}&review=1&tool=point`)
    expect(reviewHrefAt({ ...CHAT, search: '?session=s1&tool=region' }, { documentId: DOC })).toBe(
      '/app/projects/p1/chat?session=s1&review=1#message-m1'
    )
  })

  it('takes the review off and leaves the document open', () => {
    const params = clearReviewParams(
      new URLSearchParams(`doc=${DOC}&review=1&mark=ann-2&tool=point&back=%2Fapp%2Finbox&session=s1`)
    )
    expect(params.toString()).toBe(`doc=${DOC}&session=s1`)
    expect(hrefWithParams('/app/projects/p1/chat', clearReviewParams(new URLSearchParams('review=1')))).toBe(
      '/app/projects/p1/chat'
    )
  })
})

describe('back to the page the link came from', () => {
  const OPEN_POINTS = '/app/projects/p1/files/open-points?assignee=me&due=overdue'

  it('carries the page it came from, with its filters, on the Dateien link', () => {
    const href = reviewFilesHref('p1', { documentId: DOC, annotationId: 'ann-7' }, { back: OPEN_POINTS })
    const params = new URL(href, 'https://piloti.test').searchParams
    expect(params.get('mark')).toBe('ann-7')
    expect(readReviewParams(params).back).toBe(OPEN_POINTS)
  })

  it('drops a return path that is not a page of this app', () => {
    for (const back of ['https://evil.example/app/x', '//evil.example', 'javascript:alert(1)', '/api/inbox']) {
      expect(reviewFilesHref('p1', { documentId: DOC }, { back })).toBe(`/app/projects/p1/files?doc=${DOC}&review=1`)
    }
  })

  it('reads back only with the review, and never one a hand-made link points elsewhere', () => {
    expect(readReviewParams(new URLSearchParams('back=%2Fapp%2Finbox')).back).toBeNull()
    expect(readReviewParams(new URLSearchParams('review=1&back=%2F%2Fevil.example')).back).toBeNull()
    expect(readReviewParams(new URLSearchParams('review=1&back=https%3A%2F%2Fevil.example')).back).toBeNull()
  })

  it('puts back on a review link built elsewhere (a Postfach row), and leaves any other link alone', () => {
    expect(withReviewBack(`/app/projects/p1/files?doc=${DOC}&review=1&mark=ann-7`, '/app/inbox?filter=unread')).toBe(
      `/app/projects/p1/files?doc=${DOC}&review=1&mark=ann-7&back=%2Fapp%2Finbox%3Ffilter%3Dunread`
    )
    expect(withReviewBack(`/app/projects/p1/files?doc=${DOC}`, '/app/inbox')).toBe(`/app/projects/p1/files?doc=${DOC}`)
    expect(withReviewBack(`/app/office-shelf?doc=${DOC}&review=1`, null)).toBe(`/app/office-shelf?doc=${DOC}&review=1`)
  })
})

describe('opening it', () => {
  it('puts the document in the peek first, then replaces the url', async () => {
    answerWith(ROW)
    const navigate = vi.fn((_href: string, _how: 'replace' | 'push') => {
      expect(useFilePreviewStore.getState().file?.id).toBe(DOC)
    })

    await expect(
      openReviewAt({ documentId: DOC, annotationId: 'ann-7' }, { projectId: 'p1', navigate, location: CHAT })
    ).resolves.toBe('beside')

    expect(navigate).toHaveBeenCalledWith('/app/projects/p1/chat?session=s1&review=1&mark=ann-7#message-m1', 'replace')
    const state = useFilePreviewStore.getState()
    expect(state.mode).toBe('peek')
    expect(useChatStore.getState().composerSubject).toBeNull()
  })

  it('reuses the open document without reading it again, and brings a hidden peek back', async () => {
    answerWith(ROW)
    useFilePreviewStore.setState({ file: { id: DOC, filename: 'Bescheid.pdf' } as FileItem, mode: 'peek', hidden: true })

    await expect(showDocumentBeside(DOC, { projectId: 'p1' })).resolves.toBe(true)

    expect(fetch).not.toHaveBeenCalled()
    expect(useFilePreviewStore.getState().hidden).toBe(false)
  })

  it('writes no link when the document cannot be read', async () => {
    answerWith({}, false)
    const navigate = vi.fn()

    await expect(
      openReviewAt({ documentId: DOC, annotationId: 'ann-7' }, { projectId: 'p1', navigate, location: CHAT })
    ).resolves.toBe('unavailable')

    expect(navigate).not.toHaveBeenCalled()
  })

  it('opens a mark beside the personal chat, which has no project of its own', async () => {
    answerWith(ROW)
    const navigate = vi.fn()
    const personal = { pathname: '/app/personal/chat', search: '?session=s1', hash: '' }

    await expect(
      openReviewAt(
        { documentId: DOC, annotationId: 'ann-7' },
        { projectId: null, source: 'session', navigate, location: personal }
      )
    ).resolves.toBe('beside')

    expect(navigate).toHaveBeenCalledWith('/app/personal/chat?session=s1&review=1&mark=ann-7', 'replace')
    expect(useFilePreviewStore.getState().file?.id).toBe(DOC)
  })

  it('is unavailable away from a chat when the document has no project to go to', async () => {
    answerWith(ROW)
    const navigate = vi.fn()

    await expect(
      openReviewAt(
        { documentId: DOC, annotationId: 'ann-7' },
        { projectId: null, source: 'session', navigate, location: { pathname: '/app/platform/cards', search: '', hash: '' } }
      )
    ).resolves.toBe('unavailable')

    expect(navigate).not.toHaveBeenCalled()
  })

  it('goes to Dateien from a surface with no pane beside it', async () => {
    answerWith(ROW)
    const navigate = vi.fn()

    await expect(
      openReviewAt(
        { documentId: DOC, annotationId: 'ann-7' },
        { projectId: 'p1', navigate, location: { pathname: '/app/platform/cards', search: '', hash: '' } }
      )
    ).resolves.toBe('files')

    expect(navigate).toHaveBeenCalledWith(`/app/projects/p1/files?doc=${DOC}&review=1&mark=ann-7`, 'push')
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('back from a document link', () => {
  const SEARCH = '/app/search?q=REI&view=register'

  it('puts back on any link, keeping its place and hash', () => {
    expect(withBack(`/app/office-shelf?doc=${DOC}&page=3&highlight=REI+90#x`, SEARCH)).toBe(
      `/app/office-shelf?doc=${DOC}&page=3&highlight=REI+90&back=%2Fapp%2Fsearch%3Fq%3DREI%26view%3Dregister#x`
    )
  })

  it('reads back beside the doc it was written for, never a path outside the app', () => {
    expect(readDocumentBack(new URLSearchParams({ doc: DOC, back: SEARCH }))).toBe(SEARCH)
    expect(readDocumentBack(new URLSearchParams({ back: SEARCH }))).toBeNull()
    for (const back of ['https://evil.example/app/x', '//evil.example/app/x', '/\\evil.example', '/app/x\n', 'javascript:alert(1)', '/api/x']) {
      expect(readDocumentBack(new URLSearchParams({ doc: DOC, back }))).toBeNull()
      expect(withBack(`/app/office-shelf?doc=${DOC}`, back)).toBe(`/app/office-shelf?doc=${DOC}`)
    }
  })
})
