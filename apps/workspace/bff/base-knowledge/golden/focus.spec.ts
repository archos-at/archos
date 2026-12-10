import { beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import type { AuthorizedSession } from '@/lib/auth/types'
import { resolveProjectDocumentsByName } from '@/lib/documents/document-listing'
import { goldenCaseFields } from '../wire/golden-case'
import { goldenFocus } from './focus'

vi.mock('@/lib/documents/document-listing', () => ({ resolveProjectDocumentsByName: vi.fn() }))

const OPERATOR = { organizationId: 'org-1', userId: 'user-1' } as AuthorizedSession
const PLAN = '6b0f9a4e-2d1c-4f7a-9e3b-5c8d7a6b4e21'
const BOX = [
  [0.1, 0.2],
  [0.3, 0.2],
  [0.3, 0.4],
  [0.1, 0.4],
] as [number, number][]
const context = z.object({ context: goldenCaseFields(z.string(), z.string()).context })

beforeEach(() => vi.mocked(resolveProjectDocumentsByName).mockReset())

describe('a golden case framed on a plan', () => {
  it('states the plan by its file name and the place as an outline, and refuses an outline with no area', () => {
    const framed = context.parse({ context: { projectName: 'Holzbau Wien', focus: { fileName: 'EG.pdf', region: { page: 2, points: BOX } } } })
    expect(framed.context.focus).toEqual({ fileName: 'EG.pdf', region: { page: 2, points: BOX } })
    expect(context.parse({ context: {} }).context.focus).toBeUndefined()
    const line = { fileName: 'EG.pdf', region: { page: 2, points: [[0.1, 0.1], [0.2, 0.2], [0.3, 0.3]] } }
    expect(context.safeParse({ context: { focus: line } }).success).toBe(false)
  })

  it('is asked with the plan found in the case’s project, and the place as framed', async () => {
    vi.mocked(resolveProjectDocumentsByName).mockResolvedValue([{ id: PLAN }] as never)

    const focus = await goldenFocus(OPERATOR, 'project-1', { fileName: 'EG.pdf', region: { page: 2, points: BOX } })

    expect(focus).toEqual({ documentId: PLAN, region: { page: 2, points: BOX } })
    expect(resolveProjectDocumentsByName).toHaveBeenCalledWith(OPERATOR, 'project-1', ['EG.pdf'])
  })

  it('asks about the whole plan without a place, and about nothing without a focus', async () => {
    vi.mocked(resolveProjectDocumentsByName).mockResolvedValue([{ id: PLAN }] as never)

    expect(await goldenFocus(OPERATOR, 'project-1', { fileName: 'EG.pdf' })).toEqual({ documentId: PLAN })
    expect(await goldenFocus(OPERATOR, null, undefined)).toBeUndefined()
  })

  it('fails the case when the plan is missing, named twice, or the case names no project', async () => {
    vi.mocked(resolveProjectDocumentsByName).mockResolvedValueOnce([])
    await expect(goldenFocus(OPERATOR, 'project-1', { fileName: 'EG.pdf' })).rejects.toThrow('no document named "EG.pdf"')
    vi.mocked(resolveProjectDocumentsByName).mockResolvedValueOnce([{ id: PLAN }, { id: PLAN }] as never)
    await expect(goldenFocus(OPERATOR, 'project-1', { fileName: 'EG.pdf' })).rejects.toThrow('2 documents are named')
    await expect(goldenFocus(OPERATOR, null, { fileName: 'EG.pdf' })).rejects.toThrow('names no project')
  })
})
