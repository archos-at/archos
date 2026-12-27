// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { checkedPlan } from './plan'
import { ZIP_MAX_PAGES } from './zip-request'

const entries = (count: number, isPage: boolean) =>
  Array.from({ length: count }, (_, number) => ({ documentId: `${isPage}-${number}`, path: `${isPage}/${number}.pdf`, size: 1, isPage }))
const planOf = (pages: number, others: number) => checkedPlan('Alles.zip', { directories: [], entries: [...entries(pages, true), ...entries(others, false)] })

describe('how many pages one archive takes', () => {
  it('takes as many as are drawn within the wait, beside any number of files', () => {
    expect(planOf(ZIP_MAX_PAGES, 500).entries).toHaveLength(ZIP_MAX_PAGES + 500)
  })

  it('refuses more before anything is drawn', () => {
    expect(() => planOf(ZIP_MAX_PAGES + 1, 0)).toThrow(expect.objectContaining({ status: 413, details: expect.objectContaining({ reason: 'too-many-pages' }) }))
  })
})
