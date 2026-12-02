import { describe, expect, it } from 'vitest'
import { translatorFor } from '@/i18n'
import { planChecksCopy } from '@/i18n/namespaces/plan-checks'
import { chipsOf, defaultPoints, defaultTitle, focusFromChips } from './plan-defaults'
import { errorKeyOf, findingSections, notCheckedPoints, reasonText } from './findings'
import { PlanCheckRequestError } from '@/lib/plan-checks/client'
import { finishedPlanCheckFixture } from '../fixtures'

const t = translatorFor(planChecksCopy, 'en')
const de = translatorFor(planChecksCopy, 'de')

describe('the focus chips', () => {
  it('show no focus as general', () => {
    expect(chipsOf([])).toEqual(['general'])
    expect(chipsOf(['areas'])).toEqual(['areas'])
  })

  it('clear general when a focus is picked, and the focus when general is pressed', () => {
    expect(focusFromChips([], ['general', 'areas'])).toEqual(['areas'])
    expect(focusFromChips(['areas'], ['areas', 'general'])).toEqual([])
    expect(focusFromChips(['areas'], ['areas', 'openings'])).toEqual(['areas', 'openings'])
    expect(focusFromChips(['areas'], [])).toEqual([])
  })
})

describe('a plan’s defaults', () => {
  it('start with the points of each focus, in the reader’s language', () => {
    expect(defaultPoints(['areas'], t)).toEqual(['Room areas against the room schedule', 'Usable areas per unit match'])
    expect(defaultPoints(['areas'], de)).toHaveLength(2)
    expect(defaultPoints([], t)).toHaveLength(3)
    expect(defaultPoints(['areas', 'openings'], t)).toHaveLength(4)
  })

  it('names the check after its files, without extensions', () => {
    expect(defaultTitle(['Ground floor.pdf', 'Room schedule.xlsx'], t)).toBe('Plan check: Ground floor · Room schedule')
    expect(defaultTitle(['A.pdf', 'B.pdf', 'C.pdf'], t)).toBe('Plan check: A and 2 more')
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
    expect(reasonText('run_ended', t)).toBe('Not reached: the run ended first.')
    expect(reasonText('run_stopped', de)).not.toBe('run_stopped')
    expect(reasonText('The schedule states no areas', t)).toBe('The schedule states no areas')
    expect(reasonText(null, t)).toBeNull()
  })

  it('words a refusal from its status and reason, never from the server’s text', () => {
    expect(errorKeyOf(new PlanCheckRequestError(429, 'plan-check-budget'))).toBe('errors.budget')
    expect(errorKeyOf(new PlanCheckRequestError(422, 'plan-check-no-points'))).toBe('errors.noPoints')
    expect(errorKeyOf(new PlanCheckRequestError(409, 'plan-check-not-planned'))).toBe('errors.conflict')
    expect(errorKeyOf(new PlanCheckRequestError(503, 'plan-check-start-failed'))).toBe('errors.start')
    expect(errorKeyOf(new Error('boom'))).toBe('errors.generic')
  })
})
