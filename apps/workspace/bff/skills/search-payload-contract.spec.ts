// @disk-inputs: ../../tests/fixtures/skills_door/search_payload.json
/**
 * @vitest-environment node
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve as resolvePath } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/authz/organizations', () => ({ canManageSkills: vi.fn().mockReturnValue(true) }))
vi.mock('@/lib/authz/decide', () => ({ authorize: vi.fn(), can: vi.fn() }))
vi.mock('@/lib/authz/feature-flags', () => ({ requireSkillsEnabled: vi.fn().mockReturnValue(null) }))

vi.mock('./repository', () => ({
  insertSkill: vi.fn(),
  listSkillsInReach: vi.fn(),
  findSkill: vi.fn(),
  findSkillByName: vi.fn(),
  updateSkill: vi.fn(),
  deleteSkill: vi.fn(),
  listCuratedSkillActivations: vi.fn(),
  upsertCuratedSkillActivation: vi.fn(),
}))

vi.mock('./platform-repository', () => ({
  listPublishedRows: vi.fn(),
  listPlatformSkillManifests: vi.fn(),
}))

import * as repository from './repository'
import * as platformRepository from './platform-repository'
import { SKILL_SEARCH_MAX } from './types'
import { searchSkills } from './service'
import type { Skill } from '@/lib/db/schema/jobs'
import type { PlatformSkillRow } from '@/lib/db/schema/platform-skills'

const HERE = dirname(fileURLToPath(import.meta.url))
const FIXTURE = resolvePath(HERE, '../../../../tests/fixtures/skills_door/search_payload.json')
const SAMPLE = JSON.parse(readFileSync(FIXTURE, 'utf-8')) as Array<Record<string, unknown>>

const ORG = 'org_1'

const SESSION: Parameters<typeof searchSkills>[0] = {
  userId: 'user_1',
  email: 'user@example.com',
  name: null,
  accessToken: 'tok',
  organizationId: ORG,
  organizationMembershipId: 'om_1',
  role: 'member',
  permissions: [],
  featureFlags: null,
}

const VOICE_ROW: PlatformSkillRow = {
  id: 'ps-voice',
  categoryId: null,
  name: 'piloti-voice',
  description: 'Schreibt jede Antwort in der Hausstimme.',
  body: 'Kein Vorbehalt vor der Aussage.',
  metadata: {
    'grid-title': 'Piloti-Stimme',
    'grid-hidden': 'true',
    'grid-cards': 'legal_basis,calculation',
  },
  published: true,
  delivery: 'offer',
  revision: 'rev-voice',
  createdBy: 'owner',
  createdByEmail: null,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-01T00:00:00Z'),
}

const OFFER_ROW: PlatformSkillRow = {
  ...VOICE_ROW,
  id: 'ps-offer',
  name: 'oib-fire-check',
  description: 'Prüft das Projekt gegen den OIB-Brandschutz.',
  body: 'Handle als Brandschutzprüfer.',
  metadata: { 'grid-catalog': 'curated' },
  revision: 'rev-offer',
}

const ALWAYS_ROW: PlatformSkillRow = {
  ...VOICE_ROW,
  id: 'ps-always',
  name: 'data-table-analysis',
  description: 'Analysiert Tabellen deterministisch.',
  body: '# Data Table Analysis\n\nRechne deterministisch.',
  metadata: {},
  delivery: 'always',
  revision: 'rev-always',
}

const ORG_ROW: Skill = {
  id: 'skill-1',
  categoryId: null,
  organizationId: ORG,
  name: 'buero-detailpruefung',
  description: 'Prüft ein Detail gegen die Büroregeln.',
  body: 'Vergleiche das Detail mit dem Regeldetail.',
  metadata: { 'grid-agents': 'deep_researcher' },
  origin: 'org',
  scope: 'organization',
  projectId: null,
  ownerUserId: null,
  clonedFrom: null,
  enabled: true,
  createdBy: 'user_1',
  createdByEmail: null,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-01T00:00:00Z'),
}

beforeEach(() => {
  vi.mocked(platformRepository.listPublishedRows).mockResolvedValue([OFFER_ROW, ALWAYS_ROW, VOICE_ROW])
  vi.mocked(platformRepository.listPlatformSkillManifests).mockResolvedValue(
    new Map(
      [OFFER_ROW, ALWAYS_ROW, VOICE_ROW].map((row) => [row.id, [{ path: 'SKILL.md', size: 42, sha256: `sha-${row.id}`, isText: true }]]),
    ),
  )
  vi.mocked(repository.listSkillsInReach).mockResolvedValue([ORG_ROW])
  vi.mocked(repository.listCuratedSkillActivations).mockResolvedValue(
    [OFFER_ROW.name, VOICE_ROW.name].map((skillName) => ({
      organizationId: ORG,
      skillName,
      enabled: true,
      updatedBy: 'user_1',
      updatedByEmail: null,
      updatedAt: new Date('2026-01-01T00:00:00Z'),
    }))
  )
})

type Hit = { name: string; metadata: Record<string, string>; files: Array<{ path: string; size: number; sha256: string; isText: boolean }> }

const served = async (): Promise<Map<string, Hit>> => {
  const { skills } = await searchSkills(SESSION, '', SKILL_SEARCH_MAX)
  return new Map(skills.map((skill) => [skill.name, skill as unknown as Hit]))
}

describe('the search answer the agent reads its skills from', () => {
  it('is still what the door emits, hit for hit, with SKILL.md sized from the document it serves', async () => {
    const live = await served()
    expect([...live.keys()].sort()).toEqual(SAMPLE.map((row) => row.name as string).sort())
    for (const sampled of SAMPLE) {
      const hit = live.get(sampled.name as string)
      expect(hit, sampled.name as string).toBeDefined()
      const files = (sampled.files as Hit['files']).map((file) =>
        file.path === 'SKILL.md' ? { ...file, size: hit?.files[0]?.size, sha256: hit?.files[0]?.sha256 } : file,
      )
      expect(hit, sampled.name as string).toMatchObject({ ...sampled, files })
    }
  })

  it('names no agent: a skill that lists agents is offered like any other', async () => {
    const live = await served()
    expect(live.get('buero-detailpruefung')?.metadata).toEqual({ 'grid-agents': 'deep_researcher' })
  })

  it('carries the reserved metadata verbatim rather than an empty object', async () => {
    const live = await served()
    expect(live.get('piloti-voice')?.metadata).toEqual({
      'grid-title': 'Piloti-Stimme',
      'grid-hidden': 'true',
      'grid-cards': 'legal_basis,calculation',
    })
  })

  it('tells a platform skill by its delivery, and an office skill by none', async () => {
    const live = await served()
    expect(live.get('oib-fire-check')).toMatchObject({ origin: 'platform', delivery: 'offer' })
    expect(live.get('data-table-analysis')).toMatchObject({ origin: 'platform', delivery: 'always' })
    expect(live.get('buero-detailpruefung')).toMatchObject({ origin: 'org', delivery: null })
  })

  it('leaves the body to the skill itself, because the catalog of every skill would not fit one answer', async () => {
    const { skills } = await searchSkills(SESSION, '', SKILL_SEARCH_MAX)
    for (const hit of skills) expect(Object.keys(hit)).not.toContain('body')
  })
})
