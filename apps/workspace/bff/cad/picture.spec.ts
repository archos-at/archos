import { describe, expect, it } from 'vitest'
import { pictureOf, valuesReadOf } from './picture'

describe('how many elements Archicad’s own values were read for', () => {
  it('is kept with the picture, also when nothing else of it can be drawn', () => {
    const picture = pictureOf({ plan: null, valuesRead: { elements: 80, of: 200 } })
    expect(picture?.valuesRead).toEqual({ elements: 80, of: 200 })
    expect(valuesReadOf(picture)).toEqual({ elements: 80, of: 200 })
  })

  it('is told only where fewer were read than the change reaches', () => {
    expect(pictureOf({ plan: null, valuesRead: { elements: 3, of: 3 } })).toBeNull()
    expect(valuesReadOf({ valuesRead: { elements: -1, of: 2 } })).toBeUndefined()
    expect(valuesReadOf(null)).toBeUndefined()
  })
})
