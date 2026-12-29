import { expect, test } from 'bun:test'
import { ctaSeenReporter } from './cta-seen'

const CLOSING = { area: 'closing', label: 'demo' }
const sent = () => {
  const events: unknown[] = []
  return { events, capture: (...event: unknown[]) => void events.push(event) }
}

test('a call to action seen before analytics loads is reported once it has', () => {
  const reporter = ctaSeenReporter()
  const { events, capture } = sent()
  reporter.seen(CLOSING)
  expect(events).toEqual([])
  reporter.ready(capture)
  expect(events).toEqual([['cta_seen', { 'cta-area': 'closing', 'cta-label': 'demo' }]])
})

test('scrolling past it again does not count twice, another place of the same button does', () => {
  const reporter = ctaSeenReporter()
  const { events, capture } = sent()
  reporter.ready(capture)
  reporter.seen(CLOSING)
  reporter.seen(CLOSING)
  reporter.seen({ area: 'founders', label: 'demo' })
  expect(events).toHaveLength(2)
})
