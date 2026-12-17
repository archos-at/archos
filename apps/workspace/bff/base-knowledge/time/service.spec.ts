/**
 * @vitest-environment node
 *
 * The as-of route's logic (ADR-0171): the flag, the three ways to ask, and the
 * fail-closed reads. The resolver is the real one on the real evaluator; only
 * the reads are stood in for (their SQL is `time.integration.spec.ts`'s).
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./repository', () => ({ readWorkInTime: vi.fn(), readTerritoryChain: vi.fn(), readTerritoryZones: vi.fn() }))
vi.mock('../chain/load', () => ({ loadEditionBindings: vi.fn() }))
vi.mock('./works', () => ({ readableWorkIds: vi.fn() }))
vi.mock('../store/rulesets', () => ({ readRulesetsInForce: vi.fn() }))
vi.mock('@/lib/project-profile/profile-service', () => ({ getProjectProfile: vi.fn() }))
vi.mock('@/lib/authz/feature-flags', async (original) => ({
  ...(await original<typeof import('@/lib/authz/feature-flags')>()),
  isFeatureEnabled: vi.fn(
    (session: { featureFlags: string[] | null }, flag: string) =>
      session.featureFlags?.includes(flag) ?? false
  ),
}))

import { NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { getProjectProfile } from '@/lib/project-profile/profile-service'
import { asOfQuerySchema } from '@/lib/base-knowledge/wire/time'
import { readRulesetsInForce } from '../store/rulesets'
import { loadEditionBindings } from '../chain/load'
import { NO_EDITION_BINDINGS } from '../context/resolve'
import { AS_OF_RULESETS, NOW, WORKS } from './as-of-set.fixture'
import { readTerritoryChain, readTerritoryZones, readWorkInTime } from './repository'
import { editionAsOfForSession } from './service'
import { readableWorkIds } from './works'

const MEMBER: AuthorizedSession = {
  userId: 'user-1',
  email: 'user@example.com',
  name: 'Test User',
  accessToken: 'token',
  organizationId: 'org-1',
  organizationMembershipId: 'om-1',
  role: 'member',
  permissions: [],
  featureFlags: [],
}

const ask = (session: AuthorizedSession, query: Record<string, string>) =>
  editionAsOfForSession(
    session,
    asOfQuerySchema.parse({ workId: WORKS.noe.id, territoryId: 'AT-3', ...query }),
    NOW
  )

beforeEach(() => {
  vi.mocked(loadEditionBindings).mockResolvedValue(NO_EDITION_BINDINGS)
  vi.mocked(readWorkInTime).mockResolvedValue({ work: WORKS.noe, unreadable: [], truncated: false })
  vi.mocked(readTerritoryChain).mockResolvedValue(['AT-3', 'AT'])
  vi.mocked(readTerritoryZones).mockResolvedValue({ AT: 'Europe/Vienna' })
  vi.mocked(readRulesetsInForce).mockResolvedValue({
    rulesets: AS_OF_RULESETS,
    unreadable: [],
    truncated: false,
  })
})

describe('editionAsOfForSession', () => {
  it('names the edition in force on a date for a session with no feature flags (the switch is gone, ADR-0175)', async () => {
    const response = await ask(MEMBER, { asOf: '2020-01-01' })
    expect(response).toMatchObject({
      territoryChain: ['AT-3', 'AT'],
      asOf: '2020-01-01',
      answer: { status: 'determined', edition: { label: 'LGBl. 1/2015' } },
    })
  })

  it('names the edition that applied to a procedure given in the query, through its transition', async () => {
    const response = await ask(MEMBER, { filedOn: '2022-10-01', decidedOn: '2023-04-01' })
    expect(response.answer).toMatchObject({
      status: 'determined',
      edition: { label: 'LGBl. 1/2015' },
      transitions: [{ outcome: 'old_law' }],
    })
  })

  it('reads a procedure from the project’s profile, and refuses one the profile does not name', async () => {
    const fact = (value: string) => ({
      value,
      confidence: 'confirmed' as const,
      source: 'user_confirmed' as const,
      updatedAt: '2026-11-01',
    })
    vi.mocked(getProjectProfile).mockResolvedValue({
      profile: {
        facts: { 'filed_on@p1': fact('2023-02-01'), 'decided_on@p1': fact('pending') },
        goals: {},
        unknowns: [],
        assumptions: {},
      },
    } as unknown as Awaited<ReturnType<typeof getProjectProfile>>)
    const response = await ask(MEMBER, { projectId: 'project-1', procedureId: 'p1' })
    expect(response.answer).toMatchObject({ edition: { label: 'LGBl. 2023/1' } })
    expect(getProjectProfile).toHaveBeenCalledWith(MEMBER, 'project-1')
    await expect(ask(MEMBER, { projectId: 'project-1', procedureId: 'p2' })).rejects.toBeInstanceOf(
      NotFoundError
    )
  })

  it('decides nothing from an incomplete read', async () => {
    vi.mocked(readWorkInTime).mockResolvedValue({
      work: WORKS.noe,
      unreadable: ['edition:x'],
      truncated: false,
    })
    expect((await ask(MEMBER, { asOf: '2020-01-01' })).answer).toEqual({
      status: 'undetermined',
      reason: 'records_unreadable',
      recordIds: ['edition:x'],
    })
    vi.mocked(readWorkInTime).mockResolvedValue({
      work: WORKS.noe,
      unreadable: [],
      truncated: false,
    })
    vi.mocked(readRulesetsInForce).mockResolvedValue({
      rulesets: [],
      unreadable: ['ruleset:y'],
      truncated: false,
    })
    expect((await ask(MEMBER, { filedOn: '2022-10-01' })).answer).toMatchObject({
      reason: 'records_unreadable',
      recordIds: ['ruleset:y'],
    })
  })

  it('names the edition a law makes binding in the Land when the work itself dates none, as project-get base does', async () => {
    vi.mocked(readTerritoryChain).mockResolvedValue(['AT-9', 'AT'])
    vi.mocked(readWorkInTime).mockResolvedValue({
      work: { id: 'work:oib-2', historyAvailableFrom: null, editions: [{ id: 'edition:oib-2-2023', label: 'Ausgabe Mai 2023', inForceFrom: null, inForceTo: null, transition: null }] },
      unreadable: [],
      truncated: false,
    })
    vi.mocked(loadEditionBindings).mockResolvedValue({
      editions: [{ id: 'edition:oib-2-2023', workId: 'work:oib-2', designation: 'OIB-Richtlinie 2', title: 'Brandschutz', label: 'Ausgabe Mai 2023', corpusFiles: [] }],
      bindings: [{ editionId: 'edition:oib-2-2023', law: { workId: 'work:bo', designation: null, title: 'Bauordnung', provision: null, sourceUrl: null }, territoryIds: ['AT-9'], validFrom: '2023-07-01', validTo: null }],
      territoryNames: new Map([['AT-9', 'Wien']]),
    })
    const response = await editionAsOfForSession(
      MEMBER,
      asOfQuerySchema.parse({ workId: 'work:oib-2', territoryId: 'AT-9', asOf: '2026-12-16' }),
      NOW
    )
    expect(response.answer).toMatchObject({ status: 'determined', edition: { id: 'edition:oib-2-2023', label: 'Ausgabe Mai 2023', inForceFrom: '2023-07-01' }, boundBy: [{ title: 'Bauordnung' }] })
    expect(loadEditionBindings).toHaveBeenCalledWith('org-1', ['AT'])
  })

  it('names the law that binds the edition a procedure leads to', async () => {
    const asked = { filedOn: '2022-10-01', decidedOn: '2023-04-01' }
    const bare = await ask(MEMBER, asked)
    expect(bare.answer).toMatchObject({ status: 'determined', boundBy: [] })
    const editionId = bare.answer.status === 'determined' ? bare.answer.edition.id : ''
    const law = { workId: 'work:ordinance', designation: 'BTV', title: 'Bautechnikverordnung', provision: '§ 4', sourceUrl: null }
    vi.mocked(loadEditionBindings).mockResolvedValue({
      editions: [],
      bindings: [
        { editionId, law, territoryIds: ['AT-3'], validFrom: '2015-02-01', validTo: null },
        { editionId, law: { ...law, workId: 'work:elsewhere' }, territoryIds: ['AT-9'], validFrom: '2015-02-01', validTo: null },
      ],
      territoryNames: new Map(),
    })
    expect((await ask(MEMBER, asked)).answer).toMatchObject({ boundBy: [law] })
  })

  it('answers 404 for a work the office does not read', async () => {
    vi.mocked(readWorkInTime).mockResolvedValue(null)
    vi.mocked(readableWorkIds).mockResolvedValue([])
    await expect(ask(MEMBER, { asOf: '2020-01-01' })).rejects.toBeInstanceOf(NotFoundError)
  })

  it('refuses an unknown work with the closest ids and the call that lists the works, to copy', async () => {
    vi.mocked(readWorkInTime).mockResolvedValue(null)
    vi.mocked(readableWorkIds).mockResolvedValue(['work:bo-wien', 'work:oib-rl-2', 'work:oib-rl-2-1', 'work:wbtv'])
    const refusal = editionAsOfForSession(
      MEMBER,
      asOfQuerySchema.parse({ workId: 'work:at-oib-rl-2', territoryId: 'AT-6', asOf: '2026-12-17' }),
      NOW
    )
    await expect(refusal).rejects.toThrow(
      'No work work:at-oib-rl-2 that this office reads. Closest: work:oib-rl-2. The works it reads: ' +
        'call-operation {"name":"knowledge-get","input":{"view":"works","query":{"territoryId":"AT-6"}}}'
    )
  })

  it('names no closest id when none is near, and still prints the call', async () => {
    vi.mocked(readWorkInTime).mockResolvedValue(null)
    vi.mocked(readableWorkIds).mockResolvedValue(['work:wbtv'])
    await expect(ask(MEMBER, { asOf: '2020-01-01' })).rejects.toThrow(
      /^No work work:fixture-noe-bo that this office reads\. The works it reads: call-operation /
    )
  })
})

describe('asOfQuerySchema', () => {
  const parse = (query: Record<string, string>) =>
    asOfQuerySchema.safeParse({ workId: 'work:x', territoryId: 'AT-9', ...query }).success

  it('takes exactly one way of asking', () => {
    expect([
      parse({ asOf: '2020-01-01' }),
      parse({ filedOn: '2020-01-01' }),
      parse({ projectId: 'p', procedureId: 'p1' }),
    ]).toEqual([true, true, true])
    expect(parse({})).toBe(false)
    expect(parse({ asOf: '2020-01-01', filedOn: '2020-01-01' })).toBe(false)
    expect(parse({ projectId: 'p' })).toBe(false)
  })

  it('reports each refusal against a real field', () => {
    const paths = (query: Record<string, string>) =>
      asOfQuerySchema
        .safeParse({ workId: 'work:x', territoryId: 'AT-9', ...query })
        .error?.issues.map((issue) => issue.path.join('.'))
    expect(paths({})).toEqual(['asOf'])
    expect(paths({ asOf: '2020-01-01', filedOn: '2020-01-01' })).toEqual(['filedOn'])
    expect(paths({ projectId: 'p' })).toEqual(['procedureId'])
    expect(paths({ procedureId: 'p1' })).toEqual(['projectId'])
  })

  it('refuses a day that is not on the calendar', () => {
    expect(parse({ asOf: '2023-02-30' })).toBe(false)
    expect(parse({ asOf: '2024-02-29' })).toBe(true)
  })
})
