// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import { resolveProjectDocumentsByName } from '@/lib/documents/document-listing'
import { goldenFocusSchema } from '../wire/golden-case'
import { goldenFocus } from './focus'

vi.mock('@/lib/documents/document-listing', () => ({ resolveProjectDocumentsByName: vi.fn() }))

const OPERATOR = { organizationId: 'org-1', userId: 'user-1' } as AuthorizedSession
const PLAN = '6b0f9a4e-2d1c-4f7a-9e3b-5c8d7a6b4e21'
const FRAME = { file: 'EG.pdf', page: 2, box: [0.1, 0.2, 0.2, 0.25] }

beforeEach(() => {
  vi.mocked(resolveProjectDocumentsByName).mockReset()
})

describe('a golden case framed on a plan', () => {
  it('states the plan by its file name and the frame as a box, and refuses a box past the page or with no area', () => {
    expect(goldenFocusSchema.parse(FRAME)).toEqual(FRAME)
    expect(goldenFocusSchema.safeParse({ ...FRAME, box: [0.9, 0.2, 0.2, 0.25] }).success).toBe(false)
    expect(goldenFocusSchema.safeParse({ ...FRAME, box: [0.1, 0.2, 0, 0.25] }).success).toBe(false)
    expect(goldenFocusSchema.safeParse({ ...FRAME, region: {} }).success).toBe(false)
  })

  it('is asked with the plan found in the case’s project, the box as its four corners', async () => {
    vi.mocked(resolveProjectDocumentsByName).mockResolvedValue([{ id: PLAN }] as never)

    const focus = await goldenFocus(OPERATOR, 'project-1', FRAME)

    expect(focus?.documentId).toBe(PLAN)
    expect(focus?.region?.page).toBe(2)
    const corners = focus?.region?.points.map(([x, y]) => [Number(x.toFixed(4)), Number(y.toFixed(4))])
    expect(corners).toEqual([
      [0.1, 0.2],
      [0.3, 0.2],
      [0.3, 0.45],
      [0.1, 0.45],
    ])
    expect(resolveProjectDocumentsByName).toHaveBeenCalledWith(OPERATOR, 'project-1', ['EG.pdf'])
  })

  it('asks about nothing without a frame', async () => {
    expect(await goldenFocus(OPERATOR, null, undefined)).toBeUndefined()
    expect(resolveProjectDocumentsByName).not.toHaveBeenCalled()
  })

  it('fails the case when the plan is missing, named twice, or the case names no project', async () => {
    vi.mocked(resolveProjectDocumentsByName).mockResolvedValueOnce([])
    await expect(goldenFocus(OPERATOR, 'project-1', FRAME)).rejects.toThrow('no document named "EG.pdf"')
    vi.mocked(resolveProjectDocumentsByName).mockResolvedValueOnce([{ id: PLAN }, { id: PLAN }] as never)
    await expect(goldenFocus(OPERATOR, 'project-1', FRAME)).rejects.toThrow('2 documents are named')
    await expect(goldenFocus(OPERATOR, null, FRAME)).rejects.toThrow('names no project')
  })
})
