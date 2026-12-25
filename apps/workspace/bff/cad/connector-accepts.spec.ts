import { expect, it } from 'vitest'
import { inputItReads } from './connector-accepts'

it('sends a field only a newer connector reads to one whose sync accepts it, and leaves it out for an older one', () => {
  const show = { mode: 'highlight', groups: [], zoom: false, bringsIntoView: false }
  expect(inputItReads('show', show, ['show.bringsIntoView'])).toEqual(show)
  expect(inputItReads('show', show, [])).toEqual({ mode: 'highlight', groups: [], zoom: false })
})
