import { describe, expect, it } from 'vitest'
import { cadShowRequestSchema } from './show-wire'
import { shownView, WINDOW_WITHOUT_ZOOM } from './shown-view'

const asked = (body: object) => cadShowRequestSchema.parse({ groups: [{ types: ['Stair'] }], ...body })
const BY_AGENT = false
const BY_PERSON = true

describe('whether showing moves the person’s view', () => {
  it('never moves it for an agent that does not ask for zoom', () => {
    expect(shownView(asked({}), BY_AGENT)).toEqual({ zoom: false, bringsIntoView: false })
    expect(shownView(asked({ zoom: false, window: 'current' }), BY_AGENT)).toEqual({ zoom: false, bringsIntoView: false })
  })

  it('takes the person to the elements when the agent asks for zoom, in the window it names', () => {
    expect(shownView(asked({ zoom: true }), BY_AGENT)).toEqual({ zoom: true, bringsIntoView: true })
    expect(shownView(asked({ zoom: true, window: '3d' }), BY_AGENT)).toEqual({ zoom: true, window: '3d', bringsIntoView: true })
  })

  it('refuses a window an agent names without zoom, which nothing would open', () => {
    expect(() => shownView(asked({ window: '3d' }), BY_AGENT)).toThrow(WINDOW_WITHOUT_ZOOM)
    expect(() => shownView(asked({ zoom: false, window: 'plan' }), BY_AGENT)).toThrow(WINDOW_WITHOUT_ZOOM)
  })

  it('moves it on the person’s own press, framing the elements unless they press without zoom', () => {
    expect(shownView(asked({}), BY_PERSON)).toEqual({ zoom: true, bringsIntoView: true })
    expect(shownView(asked({ zoom: false, window: 'plan' }), BY_PERSON)).toEqual({ zoom: false, window: 'plan', bringsIntoView: true })
  })

  it('shows an answer again in the window it was shown in, unless the press names another', () => {
    const before = asked({ zoom: true, window: '3d' })
    expect(shownView(asked({}), BY_PERSON, before)).toEqual({ zoom: true, window: '3d', bringsIntoView: true })
    expect(shownView(asked({ window: 'plan' }), BY_PERSON, before)).toEqual({ zoom: true, window: 'plan', bringsIntoView: true })
    expect(shownView(asked({}), BY_AGENT, before)).toEqual({ zoom: false, bringsIntoView: false })
  })
})
