import { act } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { TimeAgo } from './time-ago'

const ORIGINAL_TZ = process.env.TZ

const AT = '2026-10-27T22:30:00.000Z'
const THREE_HOURS_LATER = new Date('2026-10-28T01:30:00.000Z')

const renderIn = (zone: string): string => {
  vi.stubEnv('TZ', zone)
  return renderToString(<TimeAgo date={AT} locale="de" />)
}

describe('TimeAgo', () => {
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.useFakeTimers()
    vi.setSystemTime(THREE_HOURS_LATER)
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    if (ORIGINAL_TZ === undefined) vi.stubEnv('TZ', undefined)
    else vi.stubEnv('TZ', ORIGINAL_TZ)
  })

  test('first paint does not depend on the zone of the machine that renders it (React #418)', () => {
    expect(renderIn('UTC')).toBe(renderIn('America/Los_Angeles'))
  })

  test('the server already says how long ago, with the full time in the office zone as its title', () => {
    const html = renderIn('UTC')
    expect(html).toContain('>vor 3 Stunden</time>')
    expect(html).toContain('title="27.10.2026, 23:30"')
  })

  test('hydrating a minute later rewrites nothing and reports no mismatch', async () => {
    vi.setSystemTime(new Date('2026-10-27T22:30:59.000Z'))
    const host = document.createElement('div')
    host.innerHTML = renderToString(<TimeAgo date={AT} locale="de" />)
    const served = host.textContent
    vi.setSystemTime(new Date('2026-10-27T22:31:30.000Z'))
    const mismatch = vi.fn()

    const root = await act(async () => hydrateRoot(host, <TimeAgo date={AT} locale="de" />, { onRecoverableError: mismatch }))

    expect(served).toContain('Sekunden')
    expect(host.textContent).toBe(served)
    expect(mismatch).not.toHaveBeenCalled()
    act(() => root.unmount())
  })
})
