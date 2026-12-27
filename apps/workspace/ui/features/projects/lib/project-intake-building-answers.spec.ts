import { describe, expect, it } from 'vitest'

import { withoutBuildingAnswers } from './project-intake-building-answers'

describe('withoutBuildingAnswers', () => {
  it('removes every answer of that building and none of building 10', () => {
    const answers = {
      A1: 'Haus',
      'D0@bldg1': 'a',
      'D0@bldg1__mode': 'open',
      'D2@bldg1@office': 3,
      '__building_name@bldg1': 'Alt',
      'D0@bldg10': 'b',
      '__building_name@bldg10': 'Neu',
    }
    expect(withoutBuildingAnswers(answers, 'bldg1')).toEqual({
      A1: 'Haus',
      'D0@bldg10': 'b',
      '__building_name@bldg10': 'Neu',
    })
  })
})
