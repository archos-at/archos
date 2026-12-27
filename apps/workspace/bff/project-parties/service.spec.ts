/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  parties: [] as Array<Record<string, unknown>>,
  rules: [] as Array<Record<string, unknown>>,
  roles: [] as Array<Record<string, unknown>>,
  raceOnAddress: false,
}))

vi.mock('@/lib/authz/folder-access', () => ({ DOCUMENT_WRITE_PERMISSIONS: ['project:documents:write', 'project:edit'] }))
vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: vi.fn(async () => ({ closed: false })) }))
vi.mock('@/lib/audit/service', () => ({ recordAuditEvent: vi.fn(async () => undefined) }))
vi.mock('./repository', () => ({
  loadPartyRows: vi.fn(async () => ({ parties: state.parties, rules: state.rules, roles: state.roles })),
  insertParty: vi.fn(async (_org: string, projectId: string, _user: string, { name, role }: { name: string; role: Record<string, unknown> }) => {
    const row = { id: `party-${state.parties.length + 1}`, projectId, name, ...role }
    state.parties.push(row)
    return row
  }),
  insertPartyAddress: vi.fn(async (_org: string, _project: string, _user: string, values: Record<string, unknown>) => {
    const row = { id: `rule-${state.rules.length + 1}`, ...values }
    state.rules.push(row)
    return row
  }),
  insertPartyWithAddress: vi.fn(async (_org: string, projectId: string, _user: string, values: Record<string, unknown>, rule: Record<string, unknown>) => {
    if (state.raceOnAddress) return 'address-taken'
    const { role, ...rest } = values as { role: Record<string, unknown> }
    const columns = 'roleLabel' in role ? { roleKey: null, roleId: 'role-licht' } : role
    if ('roleLabel' in role) state.roles.push({ id: 'role-licht', label: role.roleLabel as string })
    const party = { id: `party-${state.parties.length + 1}`, projectId, ...rest, ...columns }
    state.parties.push(party)
    const added = { id: `rule-${state.rules.length + 1}`, partyId: party.id, ...rule }
    state.rules.push(added)
    return { party, rule: added }
  }),
  findPartyRole: vi.fn(async () => null),
  updateParty: vi.fn(),
  deleteParty: vi.fn(),
  deletePartyAddress: vi.fn(),
}))

import { BadRequestError, ConflictError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { recordAuditEvent } from '@/lib/audit/service'
import { requireProjectAccess } from '@/lib/authz/projects'
import { insertParty, insertPartyAddress, insertPartyWithAddress, updateParty } from './repository'
import { PROJECT_PARTIES_LIMIT, PROJECT_PARTY_ADDRESSES_LIMIT } from './party-vocabulary'
import { addPartyAddress, addProjectParty, changeProjectParty, getProjectParties } from './service'

const SESSION = { organizationId: 'org-1', userId: 'user-1', email: 'pl@hartmann.example' } as AuthorizedSession
const PROJECT = 'project-1'

beforeEach(() => {
  vi.clearAllMocks()
  state.parties = [{ id: 'statik', name: 'IB Keller', roleKey: 'structural', roleId: null }]
  state.rules = []
  state.roles = []
  state.raceOnAddress = false
})

describe('addPartyAddress („Wer ist das?“)', () => {
  it('turns the answer into a rule for the exact address, checked for a writer of the project', async () => {
    const result = await addPartyAddress(SESSION, PROJECT, { address: 'S.Braun@IB-Keller.example', scope: 'address', party: { id: 'statik' } })
    expect(requireProjectAccess).toHaveBeenCalledWith(SESSION, PROJECT, ['project:documents:write', 'project:edit'])
    expect(insertPartyAddress).toHaveBeenCalledWith('org-1', PROJECT, 'user-1', { partyId: 'statik', kind: 'address', value: 's.braun@ib-keller.example' })
    expect(result.party).toMatchObject({ id: 'statik', role: { key: 'structural' }, addresses: [{ kind: 'address', value: 's.braun@ib-keller.example' }] })
    expect(recordAuditEvent).toHaveBeenCalledWith(expect.objectContaining({ action: 'project.party.address_added', targetId: PROJECT }))
  })

  it('takes the whole domain when asked', async () => {
    await addPartyAddress(SESSION, PROJECT, { address: 's.braun@ib-keller.example', scope: 'domain', party: { id: 'statik' } })
    expect(insertPartyAddress).toHaveBeenCalledWith('org-1', PROJECT, 'user-1', { partyId: 'statik', kind: 'domain', value: 'ib-keller.example' })
  })

  it('never makes a public mail domain a party’s', async () => {
    await expect(addPartyAddress(SESSION, PROJECT, { address: 'm.ernst@gmx.de', scope: 'domain', party: { id: 'statik' } })).rejects.toBeInstanceOf(BadRequestError)
    expect(insertPartyAddress).not.toHaveBeenCalled()
  })

  it('creates the new party with a role the office adds, then the rule', async () => {
    const result = await addPartyAddress(SESSION, PROJECT, {
      address: 'l@licht-raum.example',
      scope: 'address',
      party: { name: 'Licht & Raum', role: { label: 'Lichtplanung' } },
    })
    expect(insertPartyWithAddress).toHaveBeenCalledWith(
      'org-1',
      PROJECT,
      'user-1',
      { name: 'Licht & Raum', role: { roleLabel: 'Lichtplanung' } },
      { kind: 'address', value: 'l@licht-raum.example' },
    )
    expect(result.party).toMatchObject({ name: 'Licht & Raum', role: { id: 'role-licht', label: 'Lichtplanung' } })
  })

  it('refuses a sender that already belongs to a party before creating anything', async () => {
    state.rules = [{ id: 'rule-0', partyId: 'statik', kind: 'address', value: 'l@licht-raum.example' }]
    await expect(
      addPartyAddress(SESSION, PROJECT, { address: 'l@licht-raum.example', scope: 'address', party: { name: 'Licht & Raum', role: { key: 'contractor' } } }),
    ).rejects.toBeInstanceOf(ConflictError)
    expect(insertPartyWithAddress).not.toHaveBeenCalled()
  })

  it('writes a new party and its rule together: a lost race on the address leaves no party and audits nothing', async () => {
    state.raceOnAddress = true
    await expect(
      addPartyAddress(SESSION, PROJECT, { address: 'l@licht-raum.example', scope: 'address', party: { name: 'Licht & Raum', role: { key: 'contractor' } } }),
    ).rejects.toBeInstanceOf(ConflictError)
    expect(state.parties.map((party) => party.name)).toEqual(['IB Keller'])
    expect(recordAuditEvent).not.toHaveBeenCalled()
  })

  it('refuses a taken party name before it adds the office a role', async () => {
    await expect(
      addPartyAddress(SESSION, PROJECT, { address: 'k@keller-zwei.example', scope: 'address', party: { name: 'ib keller', role: { label: 'Lichtplanung' } } }),
    ).rejects.toBeInstanceOf(ConflictError)
    expect(insertPartyWithAddress).not.toHaveBeenCalled()
  })

  it('refuses a party of another project', async () => {
    await expect(addPartyAddress(SESSION, PROJECT, { address: 'a@b.example', scope: 'address', party: { id: 'elsewhere' } })).rejects.toBeInstanceOf(NotFoundError)
  })
})

describe('what a project’s parties can hold', () => {
  it('refuses a party and a rule past what every read returns, before anything is written', async () => {
    state.parties = Array.from({ length: PROJECT_PARTIES_LIMIT }, (_, at) => ({ id: `p-${at}`, name: `Partei ${at}`, roleKey: 'client', roleId: null }))
    const neu = { name: 'Neu GmbH', role: { key: 'client' as const } }
    await expect(addProjectParty(SESSION, PROJECT, neu)).rejects.toMatchObject({ details: { reason: 'too-many-parties' } })
    await expect(addPartyAddress(SESSION, PROJECT, { address: 'a@neu.example', scope: 'address', party: neu })).rejects.toBeInstanceOf(ConflictError)
    state.rules = Array.from({ length: PROJECT_PARTY_ADDRESSES_LIMIT }, (_, at) => ({ id: `r-${at}`, partyId: 'p-1', kind: 'address', value: `a${at}@b.example` }))
    await expect(addPartyAddress(SESSION, PROJECT, { address: 'a@neu.example', scope: 'address', party: { id: 'p-1' } })).rejects.toMatchObject({
      details: { reason: 'too-many-address-rules' },
    })
    expect(insertParty).not.toHaveBeenCalled()
    expect(insertPartyWithAddress).not.toHaveBeenCalled()
    expect(insertPartyAddress).not.toHaveBeenCalled()
  })
})

describe('changeProjectParty', () => {
  it('hands a role named on the spot to the write that changes the party', async () => {
    vi.mocked(updateParty).mockResolvedValueOnce('name-taken')
    await expect(changeProjectParty(SESSION, PROJECT, 'statik', { name: 'Licht & Raum', role: { label: 'Lichtplanung' } })).rejects.toBeInstanceOf(ConflictError)
    expect(updateParty).toHaveBeenCalledWith('org-1', PROJECT, 'user-1', 'statik', { name: 'Licht & Raum', role: { roleLabel: 'Lichtplanung' } })
    vi.mocked(updateParty).mockResolvedValueOnce('missing')
    await expect(changeProjectParty(SESSION, PROJECT, 'statik', { name: 'X' })).rejects.toBeInstanceOf(NotFoundError)
  })
})

describe('getProjectParties', () => {
  it('lists the parties, the default roles and the office’s own, for a reader', async () => {
    state.roles = [{ id: 'role-licht', label: 'Lichtplanung' }]
    const view = await getProjectParties(SESSION, PROJECT)
    expect(requireProjectAccess).toHaveBeenCalledWith(SESSION, PROJECT, 'project:view')
    expect(view.parties.map((party) => party.name)).toEqual(['IB Keller'])
    expect(view.roles[0]).toEqual({ key: 'client' })
    expect(view.roles.at(-1)).toEqual({ id: 'role-licht', label: 'Lichtplanung' })
    expect(view.canEdit).toBe(true)
  })
})
