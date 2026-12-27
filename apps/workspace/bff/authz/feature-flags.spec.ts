/**
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  FEATURE_FLAGS,
  FLAG_KINDS,
  REGISTRY_FLAG_SLUGS,
  flagsFromWorkOS,
  isAgentActsEnabled,
  isAgentAskEnabled,
  isAgentAuthoredDocumentsEnabled,
  isAgentWakesEnabled,
  isCollaborationEnabled,
  isFeatureEnabled,
  isIfcModelsEnabled,
  isMailImportEnabled,
  isProjectKnowledgePageEnabled,
  isSkillsEnabled,
  requireFeature,
  type KnownFeatureFlag,
} from './feature-flags'

const FLAG = FEATURE_FLAGS.modelConfiguration

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('the registry', () => {
  it('classifies every slug, and nothing that is not one', () => {
    expect(Object.keys(FLAG_KINDS).sort()).toEqual([...REGISTRY_FLAG_SLUGS].sort())
  })

  it('keeps the entitlements that cost money or widen who reads what OFF where nobody signs in', () => {
    const entitlements = REGISTRY_FLAG_SLUGS.filter((slug) => FLAG_KINDS[slug] === 'entitlement').sort()
    expect(entitlements).toEqual(
      [
        'agent-direct-edits',
        'agent-mcp',
        'agent-mcp-access',
        'agent-mcp-controls',
        'agent-mcp-secrets',
        'agent-requests',
        'agent-thread-replies',
        'byok-llm',
        'collaboration',
        'connectors',
        'deep-research',
        'drawing-measure',
        'folder-cards',
        'inbound-mail',
        'licensed-seam',
        'mail-import',
        'office-conventions',
        'office-standards',
        'platform-agent-mcp',
        'review-invites',
        'review-meetings',
        'runtime-model-config',
        'skills',
        'source-monitors',
        'task-automation',
      ].sort()
    )
  })
})

describe('where people sign in (REQUIRE_AUTH=true): WorkOS decides, fail-closed', () => {
  beforeEach(() => {
    vi.stubEnv('REQUIRE_AUTH', 'true')
  })

  it('reads flags from WorkOS', () => {
    expect(flagsFromWorkOS()).toBe(true)
  })

  it('passes only sessions carrying the flag slug', () => {
    expect(isFeatureEnabled({ featureFlags: [FLAG] }, FLAG)).toBe(true)
    expect(isFeatureEnabled({ featureFlags: ['other-flag'] }, FLAG)).toBe(false)
    expect(isFeatureEnabled({ featureFlags: [] }, FLAG)).toBe(false)
  })

  it('fails a token without the claim closed (stale session)', () => {
    expect(isFeatureEnabled({ featureFlags: null }, FLAG)).toBe(false)
  })

  it('gives a rollout no default either — absent from the claim is off', () => {
    expect(isIfcModelsEnabled({ featureFlags: [] })).toBe(false)
    expect(isAgentAuthoredDocumentsEnabled({ featureFlags: [] })).toBe(false)
    expect(isIfcModelsEnabled({ featureFlags: [FEATURE_FLAGS.ifcModels] })).toBe(true)
  })

  it.each(REGISTRY_FLAG_SLUGS)('requireFeature refuses %s with the one feature-disabled problem (RFC 9457)', async (flag) => {
    const res = requireFeature({ featureFlags: [] }, flag)
    expect(res?.status).toBe(403)
    expect(res?.headers.get('content-type')).toContain('application/problem+json')
    const body = await res?.json()
    expect(body).toEqual({
      type: 'urn:problem-type:feature-disabled',
      title: 'Forbidden',
      status: 403,
      code: 'feature_disabled',
      detail: expect.stringContaining(`feature flag \`${flag}\``),
      error: body.detail,
      feature: flag,
    })
    expect(body.detail).toMatch(/switches it on per organization/)
    expect(requireFeature({ featureFlags: [flag] }, flag)).toBeNull()
  })
})

describe('where nobody signs in (REQUIRE_AUTH unset): rollouts on, entitlements off', () => {
  beforeEach(() => {
    vi.stubEnv('REQUIRE_AUTH', '')
  })

  it('does not read flags from WorkOS', () => {
    expect(flagsFromWorkOS()).toBe(false)
  })

  it('answers each flag by its kind, whatever the session carries', () => {
    for (const slug of REGISTRY_FLAG_SLUGS) {
      const expected = FLAG_KINDS[slug] === 'rollout'
      for (const featureFlags of [null, [], [slug]] as (KnownFeatureFlag[] | null)[]) {
        expect(isFeatureEnabled({ featureFlags }, slug), `${slug} ${JSON.stringify(featureFlags)}`).toBe(
          expected
        )
      }
    }
  })

  it('so the model surfaces and filing are on, and skills and collaboration are not', () => {
    expect(isIfcModelsEnabled({ featureFlags: null })).toBe(true)
    expect(isAgentAuthoredDocumentsEnabled({ featureFlags: null })).toBe(true)
    expect(isProjectKnowledgePageEnabled({ featureFlags: null })).toBe(true)
    expect(isSkillsEnabled({ featureFlags: null })).toBe(false)
    expect(isCollaborationEnabled({ featureFlags: null })).toBe(false)
    expect(isMailImportEnabled({ featureFlags: null })).toBe(false)
    expect(isFeatureEnabled({ featureFlags: null }, FEATURE_FLAGS.deepResearch)).toBe(false)
  })
})

describe('the agent switches renamed in WorkOS (ADR-0149): only the new key turns the feature on', () => {
  beforeEach(() => {
    vi.stubEnv('REQUIRE_AUTH', 'true')
  })

  it.each([
    ['isAgentWakesEnabled', isAgentWakesEnabled, 'agent-thread-replies'],
    ['isAgentActsEnabled', isAgentActsEnabled, 'agent-direct-edits'],
    ['isAgentAskEnabled', isAgentAskEnabled, 'agent-requests'],
  ] as const)('%s is on for its registry key and for no other key', (_name, enabled, slug) => {
    expect(enabled({ featureFlags: [slug] })).toBe(true)
    expect(enabled({ featureFlags: ['agent-ask'] })).toBe(false)
    expect(enabled({ featureFlags: [] })).toBe(false)
    expect(enabled({ featureFlags: null })).toBe(false)
  })

  it('refuses requireFeature for any key but the registry one', () => {
    expect(requireFeature({ featureFlags: ['agent-ask'] }, FEATURE_FLAGS.agentAsk)).not.toBeNull()
    expect(requireFeature({ featureFlags: ['agent-direct-edits'] }, FEATURE_FLAGS.agentActs)).toBeNull()
  })
})

describe('a rollout the deployment shows', () => {
  beforeEach(() => vi.stubEnv('REQUIRE_AUTH', 'true'))

  it('is on for every office there, and off where the deployment names nothing', () => {
    expect(isFeatureEnabled({ featureFlags: [] }, FEATURE_FLAGS.projectSetupWindow)).toBe(false)
    vi.stubEnv('ROLLOUTS_SHOWN', 'ifc-models, project-setup-window')
    expect(isFeatureEnabled({ featureFlags: [] }, FEATURE_FLAGS.projectSetupWindow)).toBe(true)
    expect(isFeatureEnabled({ featureFlags: null }, FEATURE_FLAGS.projectSetupWindow)).toBe(true)
    expect(isFeatureEnabled({ featureFlags: [] }, FEATURE_FLAGS.decisionLog)).toBe(false)
  })

  it('never opens what an office has to hold', () => {
    vi.stubEnv('ROLLOUTS_SHOWN', 'byok-llm')
    expect(isFeatureEnabled({ featureFlags: [] }, FEATURE_FLAGS.byokLlm)).toBe(false)
  })
})
