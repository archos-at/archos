import { expect, it } from 'vitest'
import { cadShowRequestSchema } from './show-wire'
import { shownView } from './shown-view'

const asked = (body: object) => cadShowRequestSchema.parse({ groups: [{ types: ['Stair'] }], ...body })
const BY_AGENT = false
const BY_PERSON = true

it('moves the person’s view for an agent only when it asks for zoom, and on the person’s own press', () => {
  expect(shownView(asked({ window: 'current' }), BY_AGENT)).toEqual({ zoom: false, bringsIntoView: false })
  expect(shownView(asked({ zoom: true, window: '3d' }), BY_AGENT)).toEqual({ zoom: true, window: '3d', bringsIntoView: true })
  expect(shownView(asked({}), BY_PERSON)).toEqual({ zoom: true, bringsIntoView: true })
})
