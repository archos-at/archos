// @disk-inputs: ../../configs/knowledge-packs/at-setup.json, tests/fixtures/address-register/bev/*.csv
/**
 * @vitest-environment node
 *
 *   bash scripts/rls-test-db.sh --only bff/site-resolution/refresh.integration.spec.ts
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { strToU8, zipSync } from 'fflate'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { insertOfficeRuleset } from '@/lib/base-knowledge/store/testing/office-ruleset'
import { publishedRequest } from '@/lib/base-knowledge/platform/testing/lifecycle'
import { proposedRecordSchema } from '@/lib/base-knowledge/platform/wire'
import { AT_FACT_DEFINITIONS_VALUES, BEV_ADDRESS_REGISTER } from '@/lib/project-intake/at-setup.fixtures'
import { ReleaseRefusedError, type WithPlatform } from './import'
import { refreshRegister, RegisterRefreshError } from './refresh'
import type { AddressRegister } from './registers'

const url = process.env.TEST_DATABASE_URL
const RUN = Date.now().toString(36)
const FIXTURE = join(process.cwd(), 'tests/fixtures/address-register/bev')
const register: AddressRegister = { ...BEV_ADDRESS_REGISTER, id: `at-refresh-${RUN}`, downloadUrl: (date) => `https://register.test/${date}.zip`, latestDownloadUrl: null }
const fixture = (name: string): string => readFileSync(join(FIXTURE, name), 'utf8')

function archive(statedDate: string, addresses = Number.POSITIVE_INFINITY): Uint8Array<ArrayBuffer> {
  const [year, month, day] = statedDate.split('-')
  const files = {
    ...Object.fromEntries(['GEMEINDE.csv', 'ORTSCHAFT.csv', 'STRASSE.csv'].map((name) => [name, strToU8(fixture(name))])),
    'ADRESSE.csv': strToU8(fixture('ADRESSE.csv').split('\n').slice(0, addresses + 1).join('\n')),
    'Aktualitaetsstand.txt': strToU8(`Stichtag ${day}.${month}.${year}`),
  }
  return new Uint8Array(zipSync(files))
}

function publisher(published: Record<string, () => Response>) {
  const asked: string[] = []
  const fetchArchive = async (address: string): Promise<Response> => {
    const date = address.slice('https://register.test/'.length, -'.zip'.length)
    asked.push(date)
    return published[date]?.() ?? new Response('gone', { status: 404 })
  }
  return { asked, fetchArchive }
}

describe.skipIf(!url)('the address register refresh against Postgres', () => {
  let raw: import('postgres').Sql
  let withPlatform: WithPlatform

  const releases = () =>
    withPlatform((tx) => tx<{ reference_date: string; status: string; entry_count: number }[]>`
      SELECT reference_date::text, status, entry_count FROM address_register_releases
      WHERE register = ${register.id} ORDER BY reference_date`.then((rows) => [...rows]))
  const clear = () => withPlatform((tx) => tx`DELETE FROM address_register_releases WHERE register = ${register.id}`.then(() => undefined))

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    raw = (await import('postgres')).default(url!, { max: 1, prepare: false })
    const scope = (await import('../../workers/platform-scope.js')).default
    withPlatform = (fn) =>
      raw.begin(async (tx) => {
        await scope.enterPlatformScope(tx)
        return fn(tx)
      }) as ReturnType<typeof fn>
  })
  beforeEach(clear)
  afterAll(async () => {
    await clear()
    await raw.end()
  })

  it('imports the newest published release, then finds nothing newer and downloads it no second time', async () => {
    const { asked, fetchArchive } = publisher({
      '2026-04-01': () => new Response(archive('2026-04-01')),
      '2026-10-01': () => new Response(archive('2026-10-01')),
    })
    const first = await refreshRegister(withPlatform, register, { today: '2026-12-27', fetchArchive })
    expect(first).toMatchObject({ outcome: 'imported', referenceDate: '2026-10-01', entryCount: 20 })
    expect(asked).toEqual(['2026-12-01', '2026-11-01', '2026-10-01'])
    asked.length = 0
    expect(await refreshRegister(withPlatform, register, { today: '2026-12-28', fetchArchive })).toEqual({
      register: register.id, outcome: 'current', activeReferenceDate: '2026-10-01',
    })
    expect(asked).toEqual(['2026-12-01', '2026-11-01'])
    expect(await releases()).toEqual([{ reference_date: '2026-10-01', status: 'active', entry_count: 20 }])
  })

  it('takes the newest release from its unchanging address, and reads it again only once it was replaced', async () => {
    const withLatest = { ...register, latestDownloadUrl: 'https://register.test/latest.zip' }
    const latest = (date: string, modified: string) => () => new Response(archive(date), { headers: { 'last-modified': new Date(modified).toUTCString() } })
    const earlier = { '2026-04-01': () => new Response(archive('2026-04-01')) }
    const refresh = (published: Record<string, () => Response>) =>
      refreshRegister(withPlatform, withLatest, { today: '2026-12-28', fetchArchive: publisher(published).fetchArchive })
    await refreshRegister(withPlatform, register, { today: '2026-12-28', fetchArchive: publisher(earlier).fetchArchive })
    const october = { ...earlier, latest: latest('2026-10-01', '2026-10-16') }
    expect(await refresh(october)).toMatchObject({ outcome: 'imported', referenceDate: '2026-10-01' })
    const reread = { ...earlier, latest: () => new Response('not an archive', { headers: { 'last-modified': new Date('2026-10-16').toUTCString() } }) }
    expect(await refresh(reread)).toMatchObject({ outcome: 'current' })
    expect(await refresh({ latest: () => new Response(null, { status: 304 }) })).toMatchObject({ outcome: 'current' })
    expect(await refresh({ latest: latest('2027-04-01', '2099-04-16') })).toMatchObject({ outcome: 'imported', referenceDate: '2027-04-01' })
  })

  it('keeps the active release when the next one is truncated, wrongly dated or unreadable', async () => {
    const good = publisher({ '2026-04-01': () => new Response(archive('2026-04-01')) })
    await refreshRegister(withPlatform, register, { today: '2026-05-02', fetchArchive: good.fetchArchive })
    const attempt = (response: () => Response) =>
      refreshRegister(withPlatform, register, { today: '2026-10-20', fetchArchive: publisher({ '2026-10-01': response }).fetchArchive })
    await expect(attempt(() => new Response(archive('2026-10-01', 5)))).rejects.toThrow(ReleaseRefusedError)
    await expect(attempt(() => new Response(archive('2025-10-01')))).rejects.toThrow(/says it is of 2025-10-01/)
    await expect(attempt(() => new Response('not an archive'))).rejects.toThrow(/not a zip/)
    await expect(attempt(() => new Response('busy', { status: 503 }))).rejects.toThrow(/answered 503/)
    await expect(attempt(() => new Response('<html>', { headers: { 'content-type': 'text/html' } }))).resolves.toMatchObject({ outcome: 'current' })
    expect(await releases()).toEqual([{ reference_date: '2026-04-01', status: 'active', entry_count: 20 }])
  })

  it('fails when nothing is published and the active release is missing or over a year old', async () => {
    const nothing = publisher({})
    await expect(refreshRegister(withPlatform, register, { today: '2026-12-27', fetchArchive: nothing.fetchArchive })).rejects.toThrow(RegisterRefreshError)
    const once = publisher({ '2026-04-01': () => new Response(archive('2026-04-01')) })
    await refreshRegister(withPlatform, register, { today: '2026-05-02', fetchArchive: once.fetchArchive })
    await expect(refreshRegister(withPlatform, register, { today: '2027-04-30', fetchArchive: nothing.fetchArchive })).resolves.toMatchObject({ outcome: 'current' })
    await expect(refreshRegister(withPlatform, register, { today: '2027-05-01', fetchArchive: nothing.fetchArchive })).rejects.toThrow(/active one is 2026-04-01/)
  })

  it('reads the registers of the released records alone, never an office’s own', async () => {
    const { readPlatformSetupRulesetsInForce } = await import('@/lib/base-knowledge/store/rulesets')
    const key = `setup-${RUN}`
    const values = { ...AT_FACT_DEFINITIONS_VALUES, territoryIds: ['XR'] }
    const own = await insertOfficeRuleset(`org_refresh_${RUN}`, values, { createdBy: 'user_refresh', provenance: { proposedBy: 'person' }, inForce: true })
    await publishedRequest(
      {
        title: `Refresh ${RUN}`,
        countryId: 'XR',
        records: [{ type: 'territory', id: 'XR', kind: 'country', name: 'Refreshland' }, { type: 'ruleset', key, values }].map((record) => proposedRecordSchema.parse(record)),
      },
      { author: 'user_refresh_author', expert: 'user_refresh_expert' }
    )
    const ids = (await readPlatformSetupRulesetsInForce('test')).rulesets.map((ruleset) => ruleset.id)
    expect(ids).toContain(`ruleset:${key}`)
    expect(ids).not.toContain(own)
  })
})
