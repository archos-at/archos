import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import { namesPersonalScope } from './conversation-audience'

describe('a request that names the asker’s own shelf', () => {
  it('is seen in the query, the body, and a copy’s target shelf', () => {
    expect(namesPersonalScope({ query: { scope: 'personal' } } as never)).toBe(true)
    expect(namesPersonalScope({ body: { scope: 'personal' } } as never)).toBe(true)
    expect(namesPersonalScope({ body: { documentIds: ['d'], target: { scope: 'personal' } } } as never)).toBe(true)
  })

  it('is not seen when the copy goes to a project or the office shelf', () => {
    expect(namesPersonalScope({ body: { target: { scope: 'project', projectId: 'p' } } } as never)).toBe(false)
    expect(namesPersonalScope({ body: { target: { scope: 'office_shelf' } } } as never)).toBe(false)
    expect(namesPersonalScope({} as never)).toBe(false)
  })
})
