/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/files/client', () => ({ files: { file: vi.fn() } }))
vi.mock('@/lib/files/blobs', () => ({ readBlob: vi.fn() }))
vi.mock('@/lib/conversations/draft-rendition', () => ({ officePdf: vi.fn() }))
vi.mock('./upload-link-stagings', () => ({ isLiveUploadLink: vi.fn() }))

import { NotFoundError, UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { officePdf } from '@/lib/conversations/draft-rendition'
import { readBlob } from '@/lib/files/blobs'
import { files } from '@/lib/files/client'
import { uploadLinkHome } from '@/lib/files/home'
import { RUN_FILE_GONE, renderRunFile } from './run-file-rendition'
import { isLiveUploadLink } from './upload-link-stagings'

const session = { organizationId: 'org_1', userId: 'user_1' } as AuthorizedSession
const STAGED = '6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b'
const PPTX = 'application/vnd.openxmlformats-officedocument.presentationml.presentation'

function staged(media: string, home = uploadLinkHome('user_1'), size = 10) {
  vi.mocked(files.file).mockResolvedValue({ id: STAGED, home, media, size, sha256: 'x', created: '2026-12-16T00:00:00Z' } as never)
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(isLiveUploadLink).mockResolvedValue(true)
  vi.mocked(readBlob).mockResolvedValue(new Uint8Array([1, 2, 3]))
})

describe('renderRunFile', () => {
  it('turns a PowerPoint file a run returned into its PDF, as a draft is', async () => {
    staged(PPTX)
    vi.mocked(officePdf).mockResolvedValue(new Uint8Array([37, 80, 68, 70]))

    const answer = await renderRunFile(session, STAGED)

    expect(answer.headers.get('content-type')).toBe('application/pdf')
    expect(new Uint8Array(await answer.arrayBuffer())).toEqual(new Uint8Array([37, 80, 68, 70]))
    expect(vi.mocked(officePdf).mock.calls[0]?.[2]).toMatchObject({ filename: 'file.pptx', contentType: PPTX })
  })

  it('hands a PNG or a PDF on as it is', async () => {
    staged('image/png')
    const answer = await renderRunFile(session, STAGED)
    expect(answer.headers.get('content-type')).toBe('image/png')
    expect(officePdf).not.toHaveBeenCalled()
  })

  it('reads only a file staged for the caller, and only while its link lives', async () => {
    staged(PPTX, uploadLinkHome('user_2'))
    await expect(renderRunFile(session, STAGED)).rejects.toThrow(RUN_FILE_GONE)

    staged(PPTX)
    vi.mocked(isLiveUploadLink).mockResolvedValue(false)
    await expect(renderRunFile(session, STAGED)).rejects.toBeInstanceOf(NotFoundError)
    expect(vi.mocked(isLiveUploadLink)).toHaveBeenCalledWith('org_1', 'user_1', STAGED)

    vi.mocked(files.file).mockResolvedValue(null)
    await expect(renderRunFile(session, STAGED)).rejects.toBeInstanceOf(NotFoundError)
    expect(readBlob).not.toHaveBeenCalled()
  })

  it('refuses a file no look can draw', async () => {
    staged('text/csv')
    await expect(renderRunFile(session, STAGED)).rejects.toBeInstanceOf(UnprocessableError)
  })
})
