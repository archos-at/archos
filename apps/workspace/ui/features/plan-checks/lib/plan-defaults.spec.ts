import { describe, expect, it } from 'vitest'
import { translatorFor } from '@/i18n'
import { planChecksCopy } from '@/i18n/namespaces/plan-checks'
import { defaultPoints, focusFromChips } from './plan-defaults'
import { checkResult, errorKeyOf, findingSections, notCheckedPoints, reasonText, uncheckedPoints } from './findings'
import { PlanCheckRequestError } from '@/lib/plan-checks/client'
import { finishedPlanCheckFixture, planCheckFixture } from '../fixtures'

const t = translatorFor(planChecksCopy, 'en')
const de = translatorFor(planChecksCopy, 'de')

describe('the focus chips', () => {
  it('clear general when a focus is picked, and the focus when general is pressed', () => {
    expect(focusFromChips([], ['general', 'areas'])).toEqual(['areas'])
    expect(focusFromChips(['areas'], ['areas', 'general'])).toEqual([])
    expect(focusFromChips(['areas'], ['areas', 'openings'])).toEqual(['areas', 'openings'])
    expect(focusFromChips(['areas'], [])).toEqual([])
  })
})

describe('a plan’s defaults', () => {
  it('start with the points of each focus, in the reader’s language', () => {
    expect(defaultPoints(['areas'], t)).toEqual(['Room areas against the room list', 'Usable areas per unit match'])
    expect(defaultPoints(['areas'], de)).toHaveLength(2)
    expect(defaultPoints([], t)).toHaveLength(3)
    expect(defaultPoints(['areas', 'openings'], t)).toHaveLength(4)
  })
})

describe('the findings view', () => {
  it('groups findings in a fixed order and folds what complies', () => {
    const sections = findingSections([
      ...finishedPlanCheckFixture().findingList,
      { ...finishedPlanCheckFixture().findingList[0], annotationId: 'x', group: 'met' },
    ])
    expect(sections.map((section) => [section.group, section.findings.length, section.folded])).toEqual([
      ['deviation', 2, false],
      ['undecidable', 1, false],
      ['met', 1, true],
    ])
  })

  it('lists the points not checked or not decidable, and words a run’s own reason', () => {
    expect(notCheckedPoints(finishedPlanCheckFixture().points).map((point) => point.position)).toEqual([2])
    expect(reasonText('run_ended', t)).toBe('The check ended before it got here.')
    expect(reasonText('run_stopped', de)).not.toBe('run_stopped')
    expect(reasonText('The schedule states no areas', t)).toBe('The schedule states no areas')
    expect(reasonText(null, t)).toBeNull()
  })

  it('sums a check up by what waits for the person, what was checked and what could not be', () => {
    const done = finishedPlanCheckFixture()
    expect(checkResult(done)).toEqual({ headline: 'pending', pending: 2, notChecked: 1, checked: 1, total: 2 })
    const decided = { ...done, findingList: done.findingList.map((finding) => ({ ...finding, status: 'open' as const })) }
    expect(checkResult(decided).headline).toBe('decided')
    expect(checkResult({ ...done, findingList: [] }).headline).toBe('cleanPartly')
    const allChecked = done.points.map((point) => ({ ...point, outcome: 'checked' as const, reason: null }))
    expect(checkResult({ ...done, findingList: [], points: allChecked }).headline).toBe('clean')
    const met = { ...done.findingList[0], group: 'met' as const }
    expect(checkResult({ ...done, findingList: [met], points: allChecked })).toMatchObject({ headline: 'clean', pending: 0 })
    const cancelled = planCheckFixture({ status: 'cancelled' })
    expect(checkResult(cancelled)).toMatchObject({ headline: 'cancelled', notChecked: 2 })
    expect(uncheckedPoints(cancelled).map((point) => point.reason)).toEqual(['run_stopped', 'run_stopped'])
    expect(uncheckedPoints(planCheckFixture({ status: 'running' }))).toEqual([])
  })

  it('words a refusal from its status and reason, never from the server’s text', () => {
    expect(errorKeyOf(new PlanCheckRequestError(429, 'plan-check-budget'))).toBe('errors.budget')
    expect(errorKeyOf(new PlanCheckRequestError(422, 'plan-check-no-points'))).toBe('errors.noPoints')
    expect(errorKeyOf(new PlanCheckRequestError(409, 'plan-check-not-planned'))).toBe('errors.conflict')
    expect(errorKeyOf(new PlanCheckRequestError(503, 'plan-check-start-failed'))).toBe('errors.start')
    expect(errorKeyOf(new Error('boom'))).toBe('errors.generic')
  })
})
