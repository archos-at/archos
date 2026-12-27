import { expect, it } from 'vitest'
import { stricterTelemetry } from './machine-telemetry'

it('reports from a computer no more than the stricter of its IT and its office chose', () => {
  expect(stricterTelemetry('on', 'errors')).toBe('errors')
  expect(stricterTelemetry('off', 'on')).toBe('off')
})
