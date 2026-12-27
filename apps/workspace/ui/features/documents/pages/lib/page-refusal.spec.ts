// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { pageRefusal } from './page-refusal'

const refused = (status: number, code: string, details?: unknown) => pageRefusal(status, { error: 'refused', code, details })

describe('why a page was not written', () => {
  it.each([
    ['in-review', 'inReview'],
    ['open-draft', 'openDraft'],
    ['archived', 'archived'],
    ['held', 'held'],
    ['busy', 'busy'],
  ])('reads the reason %s off a conflict', (reason, refusal) => {
    expect(refused(409, 'CONFLICT', { reason })).toBe(refusal)
  })

  it('tells a missing right, a missing page and a screened name apart', () => {
    expect(refused(403, 'FORBIDDEN')).toBe('noRight')
    expect(refused(404, 'NOT_FOUND')).toBe('gone')
    expect(refused(422, 'UPLOAD_SCREENED')).toBe('screened')
    expect(refused(422, 'UNPROCESSABLE', { reason: 'page_left_open' })).toBe('leftOpen')
  })

  it('names no reason for a failure nobody decided', () => {
    expect(refused(500, 'INTERNAL')).toBeNull()
    expect(refused(409, 'CONFLICT', { reason: 'something-new' })).toBeNull()
    expect(refused(409, 'CONFLICT', null)).toBeNull()
    expect(pageRefusal(502, null)).toBeNull()
  })
})
