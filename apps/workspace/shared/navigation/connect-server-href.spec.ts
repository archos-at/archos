import { describe, expect, it } from 'vitest'
import { scrubSensitiveQuery } from '@/lib/analytics/posthog-scrub'
import { codeInFragment, connectServerHref } from './connect-server-href'

const CODE = '7K3QD-M9XTB-4RWHZ-P2VCE'

describe('the address of a link to connect the office’s server', () => {
  it('carries the code where no server is sent it, and hands it to the page', () => {
    const address = new URL(connectServerHref('https://office.example', CODE))
    expect(address.pathname + address.search).toBe('/connect-server')
    expect(codeInFragment(address.hash)).toBe(CODE)
    expect(codeInFragment('')).toBeNull()
  })

  it('loses the code on the way to analytics', () => {
    expect(scrubSensitiveQuery(connectServerHref('https://office.example', CODE))).not.toContain('7K3QD')
  })
})
