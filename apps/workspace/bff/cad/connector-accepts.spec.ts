import { describe, expect, it } from 'vitest'
import { FIELDS_SENT_WHEN_ACCEPTED, inputItReads } from './connector-accepts'
import { cadShowCallSchema } from './show-wire'

const show = { mode: 'highlight', groups: [], zoom: false, bringsIntoView: false }

describe('the input a connector gets', () => {
  it('carries a field only a newer connector reads to one whose sync accepts it', () => {
    expect(inputItReads('show', show, ['show.bringsIntoView'])).toEqual(show)
  })

  it('leaves that field out for a connector installed before it, and keeps the rest as it was', () => {
    expect(inputItReads('show', show, [])).toEqual({ mode: 'highlight', groups: [], zoom: false })
    expect(inputItReads('show', show, ['undo.bringsIntoView'])).toEqual({ mode: 'highlight', groups: [], zoom: false })
    expect(inputItReads('elements', { types: ['Door'] }, [])).toEqual({ types: ['Door'] })
  })

  it('names only fields the kind’s input has', () => {
    expect(FIELDS_SENT_WHEN_ACCEPTED.show.every((field) => field in cadShowCallSchema.shape)).toBe(true)
  })
})
