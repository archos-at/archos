/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { parseQueryContext } from './proxy-request'

describe('parseQueryContext', () => {
  it('reads the project and the conversation, treating empty values as absent', () => {
    expect(parseQueryContext(new URLSearchParams('projectId=p1&conversationId='))).toEqual({
      projectId: 'p1',
      conversationId: undefined,
    })
  })
})
