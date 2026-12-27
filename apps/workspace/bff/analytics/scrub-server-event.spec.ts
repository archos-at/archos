/**
 * @vitest-environment node
 */
import { describe, expect, test, vi } from 'vitest'

import { scrubServerEvent } from './scrub-server-event'

describe('scrubServerEvent', () => {
  test('scrubs nested properties, arrays and the person bags', () => {
    const event = {
      event: '$exception',
      properties: {
        $current_url: 'https://app.example/cb?code=abc&state=def',
        nested: { href: 'https://x.example/i?sig=1&w=2', list: ['/a?token=1', '/cb#access_token=1&view=2', 'fine'] },
        count: 3,
        flag: true,
        nothing: null,
      },
      $set: { last_url: '/p?secret=1' },
      $set_once: { first_url: '/p?key=1&x=1' },
    }

    const scrubbed = scrubServerEvent(event)

    expect(scrubbed.properties).toEqual({
      $current_url: 'https://app.example/cb',
      nested: { href: 'https://x.example/i?w=2', list: ['/a', '/cb#view=2', 'fine'] },
      count: 3,
      flag: true,
      nothing: null,
    })
    expect(scrubbed.$set).toEqual({ last_url: '/p' })
    expect(scrubbed.$set_once).toEqual({ first_url: '/p?x=1' })
    expect(scrubbed.event).toBe('$exception')
  })

  test('clears the properties instead of sending them unscrubbed when rewriting fails', () => {
    vi.spyOn(console, 'debug').mockImplementation(() => {})
    const hostile = {
      event: 'x',
      properties: {
        get boom(): string {
          throw new Error('getter exploded')
        },
      },
    }

    const scrubbed = scrubServerEvent(hostile)

    expect(scrubbed.event).toBe('x')
    expect(scrubbed.properties).toEqual({})
  })
})
