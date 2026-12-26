// @disk-inputs: ../../deploy/posthog/feature-usage/unmapped.sql, ../../deploy/posthog/views/agent_tool_events.sql, ../../deploy/posthog/views/feature_catalog.sql, ../../deploy/posthog/views/feature_events.sql
/**
 * @vitest-environment node
 */
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { expectGenerated } from '@/test-utils/generated-file'
import { agentToolEvents, featureCatalog, featureEvents, unmapped } from './posthog-views'

const POSTHOG = join(process.cwd(), '../../deploy/posthog')

it.each([
  ['views/feature_events.sql', featureEvents],
  ['views/feature_catalog.sql', featureCatalog],
  ['views/agent_tool_events.sql', agentToolEvents],
  ['feature-usage/unmapped.sql', unmapped],
])('%s is what the feature map generates', (path, render) => {
  expectGenerated(join(POSTHOG, path), render())
})

it('counts the use of a part for the feature it is a part of', () => {
  expect(featureEvents()).toContain("transform(part, ['docs.measure_scale', 'docs.measure_rooms'], ['docs.measure', 'docs.measure'], part) AS feature")
  expect(featureCatalog()).not.toContain('docs.measure_rooms')
})
