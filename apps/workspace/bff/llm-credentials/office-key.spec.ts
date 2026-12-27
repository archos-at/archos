/**
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const getOrganization = vi.hoisted(() => vi.fn())
vi.mock('@/lib/workos/client', () => ({ getWorkOS: () => ({ organizations: { getOrganization } }) }))
vi.mock('./office-key-repository', () => ({ getOfficeKey: vi.fn(), insertOfficeKeyIfNone: vi.fn() }))
vi.mock('./office-key-limit', () => ({ officeKeyLimitUsd: vi.fn(async () => 250) }))
vi.mock('./office-key-events', () => ({ announceOfficeKeyProblem: vi.fn() }))

import { announceOfficeKeyProblem } from './office-key-events'
import { getOfficeKey, insertOfficeKeyIfNone } from './office-key-repository'
import { resolveOfficeKey } from './office-key'
import { encryptLocal } from './secret-store'

const CREATED = 'sk-or-v1-created' // pragma: allowlist secret
const HELD = 'sk-or-v1-held' // pragma: allowlist secret

let nth = 0
let org = ''
const openrouter = vi.fn<typeof fetch>()

const createdAnswer = () => Response.json({ key: CREATED, data: { hash: 'hash-created' } }, { status: 201 })
const calls = (method: string) => openrouter.mock.calls.filter(([, init]) => init?.method === method)
const heldRow = () => ({
  organizationId: org,
  id: 'row-1',
  openrouterHash: 'hash-held',
  secretBackend: 'local-aes-gcm',
  vaultObjectId: null,
  encryptedKey: encryptLocal(org, 'row-1', HELD),
  keyFingerprint: 'fp-held',
  createdAt: new Date(),
})

beforeEach(() => {
  org = `org_${(nth += 1)}`
  vi.stubEnv('OPENROUTER_MANAGEMENT_KEY', 'sk-management')
  vi.stubEnv('OPENROUTER_BASE_URL', undefined)
  vi.stubEnv('OFFICE_MODEL_KEYS_FOR', 'all')
  vi.mocked(announceOfficeKeyProblem).mockReset()
  vi.stubEnv('BYOK_SECRET_BACKEND', 'local')
  vi.stubEnv('BYOK_LOCAL_KEK', Buffer.alloc(32, 7).toString('base64'))
  vi.stubGlobal('fetch', openrouter)
  openrouter.mockReset().mockImplementation(async (_url, init) => (init?.method === 'POST' ? createdAnswer() : Response.json({ deleted: true })))
  getOrganization.mockReset().mockResolvedValue({ id: org })
  vi.mocked(getOfficeKey).mockReset().mockResolvedValue(null)
  vi.mocked(insertOfficeKeyIfNone).mockReset().mockResolvedValue(true)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('resolveOfficeKey', () => {
  it.each(['', 'org_another'])('answers null, and asks nobody, for an office that %j does not switch on', async (offices) => {
    vi.stubEnv('OFFICE_MODEL_KEYS_FOR', offices)
    expect(await resolveOfficeKey(org)).toBeNull()
    expect(getOfficeKey).not.toHaveBeenCalled()
    expect(openrouter).not.toHaveBeenCalled()
  })

  it('serves an office switched on by its id, and refuses where no key can be created for it', async () => {
    vi.stubEnv('OFFICE_MODEL_KEYS_FOR', `org_another, ${org}`)
    vi.stubEnv('OPENROUTER_MANAGEMENT_KEY', ' ')
    await expect(resolveOfficeKey(org)).rejects.toMatchObject({ status: 503 })
    expect(announceOfficeKeyProblem).toHaveBeenCalledWith(org, 'not_created')
  })

  it('serves the key it holds without creating one', async () => {
    vi.mocked(getOfficeKey).mockResolvedValue(heldRow())
    expect(await resolveOfficeKey(org)).toEqual({ apiKey: HELD, keyFingerprint: 'fp-held' })
    expect(openrouter).not.toHaveBeenCalled()
  })

  it('creates a capped key named after the office on first use, and stores no plaintext', async () => {
    expect(await resolveOfficeKey(org)).toMatchObject({ apiKey: CREATED })
    const [url, init] = calls('POST')[0]
    expect(url).toBe('https://openrouter.ai/api/v1/keys')
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer sk-management')
    expect(JSON.parse(String(init?.body))).toEqual({
      name: `office ${org}`,
      tags: [{ key: 'office', value: org }],
      limit: 250,
      limit_reset: 'monthly',
    })
    const [row] = vi.mocked(insertOfficeKeyIfNone).mock.calls[0]
    expect(row).toMatchObject({ organizationId: org, openrouterHash: 'hash-created', secretBackend: 'local-aes-gcm' })
    expect(JSON.stringify(row)).not.toContain(CREATED)
  })

  it('creates one key however many calls arrive at once', async () => {
    const keys = await Promise.all([resolveOfficeKey(org), resolveOfficeKey(org), resolveOfficeKey(org)])
    expect(new Set(keys.map((key) => key?.apiKey))).toEqual(new Set([CREATED]))
    expect(calls('POST')).toHaveLength(1)
  })

  it('takes the key another replica stored first and deletes its own', async () => {
    vi.mocked(insertOfficeKeyIfNone).mockResolvedValue(false)
    vi.mocked(getOfficeKey).mockResolvedValueOnce(null).mockResolvedValue(heldRow())
    expect(await resolveOfficeKey(org)).toMatchObject({ apiKey: HELD })
    expect(calls('DELETE').map(([url]) => url)).toEqual(['https://openrouter.ai/api/v1/keys/hash-created'])
  })

  it('leaves no key alive at OpenRouter when it cannot be stored', async () => {
    vi.mocked(insertOfficeKeyIfNone).mockRejectedValue(new Error('database down'))
    await expect(resolveOfficeKey(org)).rejects.toThrow('database down')
    expect(calls('DELETE')).toHaveLength(1)
  })

  it('keeps the key when only the answer of the database was lost', async () => {
    vi.mocked(insertOfficeKeyIfNone).mockImplementation(async (row) => {
      vi.mocked(getOfficeKey).mockResolvedValue({ ...heldRow(), ...row, createdAt: new Date() } as never)
      throw new Error('connection lost')
    })
    expect(await resolveOfficeKey(org)).toMatchObject({ apiKey: CREATED })
    expect(calls('DELETE')).toHaveLength(0)
  })

  it('deletes nothing while nobody can say whether the key was stored', async () => {
    vi.mocked(getOfficeKey).mockResolvedValueOnce(null).mockRejectedValue(new Error('database down'))
    vi.mocked(insertOfficeKeyIfNone).mockRejectedValue(new Error('connection lost'))
    await expect(resolveOfficeKey(org)).rejects.toThrow('database down')
    expect(calls('DELETE')).toHaveLength(0)
  })

  it('creates nothing for an organization WorkOS does not know', async () => {
    getOrganization.mockRejectedValue(Object.assign(new Error('missing'), { status: 404 }))
    await expect(resolveOfficeKey(org)).rejects.toMatchObject({ status: 404 })
    expect(openrouter).not.toHaveBeenCalled()
  })

  it('refuses when OpenRouter does, and does not ask again for every call', async () => {
    openrouter.mockImplementation(async () => new Response('no', { status: 401 }))
    await expect(resolveOfficeKey(org)).rejects.toMatchObject({ status: 503 })
    await expect(resolveOfficeKey(org)).rejects.toMatchObject({ status: 503 })
    expect(calls('POST')).toHaveLength(1)
  })

  it('refuses when the key it holds cannot be read, and creates no second one', async () => {
    vi.mocked(getOfficeKey).mockResolvedValue({ ...heldRow(), encryptedKey: '{"v":1}' })
    await expect(resolveOfficeKey(org)).rejects.toMatchObject({ status: 503 })
    expect(announceOfficeKeyProblem).toHaveBeenCalledWith(org, 'unreadable')
    expect(openrouter).not.toHaveBeenCalled()
  })
})
