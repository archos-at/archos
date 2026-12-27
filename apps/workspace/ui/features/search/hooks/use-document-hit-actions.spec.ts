// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { documentShelfPlaceOf } from './use-document-hit-actions'

describe('asking about a search hit asks on the shelf it lies on', () => {
  it('a project hit asks in its project', () => {
    expect(documentShelfPlaceOf({ shelf: 'project', projectId: 'p1' })).toEqual({ projectId: 'p1' })
  })

  it.each(['office_shelf', 'personal'] as const)('a hit of %s asks in the personal chat, naming its shelf', (shelf) => {
    expect(documentShelfPlaceOf({ shelf, projectId: null })).toEqual({ projectId: null, shelf })
  })

  it('a project hit without its project has nowhere to ask', () => {
    expect(documentShelfPlaceOf({ shelf: 'project', projectId: null })).toBeNull()
  })
})
