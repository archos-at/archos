import { beforeEach, describe, expect, it, vi } from 'vitest'

const stageFile = vi.fn()
const recordUploadLink = vi.fn()
const link = vi.fn()

vi.mock('@/lib/db/tenant-context', () => ({ withTenant: (_scope: unknown, fn: () => unknown) => fn() }))
vi.mock('@/lib/storage/admission', () => ({ stageFile: (...args: unknown[]) => stageFile(...args) }))
vi.mock('@/lib/documents/upload-link-stagings', () => ({ recordUploadLink: (...args: unknown[]) => recordUploadLink(...args) }))
vi.mock('@/lib/files/client', () => ({ files: { link: (...args: unknown[]) => link(...args) } }))

import { uploadLinkHome } from '@/lib/files/home'
import type { AgentPrincipal } from './principal'
import { linkRunFile, RUN_FILE_LINK_SECONDS } from './script-run-link'

const principal = { session: { organizationId: 'org_1', userId: 'user_1' } } as unknown as AgentPrincipal
const file = { name: 'deck.pptx', bytes: new Uint8Array(5 * 1024 * 1024), mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' }

describe('linkRunFile', () => {
  beforeEach(() => {
    stageFile.mockReset().mockResolvedValue(undefined)
    recordUploadLink.mockReset().mockResolvedValue(undefined)
    link.mockReset().mockResolvedValue({ url: 'https://files.example/deck', expires: '2026-12-16T17:00:00.000Z' })
  })

  it('records a staged row that document-upload can claim and the sweep forgets once the link expired', async () => {
    const before = Date.now()
    const answer = await linkRunFile(principal, file)

    expect('linked' in answer).toBe(true)
    if (!('linked' in answer)) return
    const stagedFileId = answer.linked.stagedFileId
    expect(stageFile).toHaveBeenCalledWith('org_1', stagedFileId, uploadLinkHome('user_1'), expect.objectContaining({ length: file.bytes.byteLength }))
    const [row] = recordUploadLink.mock.calls[0] as [{ fileId: string; userId: string; size: number; stagedAt: Date; expiresAt: Date }]
    expect(row).toMatchObject({ fileId: stagedFileId, organizationId: 'org_1', userId: 'user_1', size: file.bytes.byteLength })
    expect(row.stagedAt.getTime()).toBeGreaterThanOrEqual(before)
    expect(row.expiresAt.getTime() - row.stagedAt.getTime()).toBe(RUN_FILE_LINK_SECONDS * 1000)
  })
})
