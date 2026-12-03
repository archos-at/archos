import { describe, expect, it } from 'vitest'
import { decidedRun, keptRun } from './count-run'

const run = { run: 1, revision: 0, saved: false, savedAs: null }

describe('a kept count', () => {
  it('is no longer kept once a place is decided, so Keep saves the revised count', () => {
    const kept = keptRun(run, { run: 1, revision: 0 }, 'ann_1')
    expect(kept).toMatchObject({ saved: true, savedAs: 'ann_1' })
    expect(decidedRun(kept)).toMatchObject({ saved: false, savedAs: 'ann_1', revision: 1 })
  })

  it('marks only the count that started the save as kept', () => {
    expect(keptRun({ ...run, run: 2 }, { run: 1, revision: 0 }, 'ann_1')).toEqual({ ...run, run: 2 })
    expect(keptRun({ ...run, revision: 1 }, { run: 1, revision: 0 }, 'ann_1')).toMatchObject({ saved: false, savedAs: 'ann_1' })
  })
})
