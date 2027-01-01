/**
 * @vitest-environment node
 *
 * A document that reached the project another way, found again on the office’s server, against a REAL
 * Postgres through the restricted runtime role:
 *
 *   scripts/rls-test-db.sh --only bff/file-server/recognise.integration.spec.ts
 */
import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import { FakeProgram } from './testing/program'
import {
  access,
  background,
  ORG,
  sessionOf,
  ADMIN,
  ANNA,
  BEN,
  LINDENGASSE,
  SECTION,
  refusalOf,
  service,
  connection,
  withTenant,
  projectId,
  stored,
  execute,
  connected,
  linked,
  keep,
  PLAN,
  IN_PLANS,
  originNow,
  uploaded,
  linksOf,
  useOffice,
} from '@/test-utils/file-server-office'
import type { InProject } from './wire'

const url = process.env.TEST_DATABASE_URL

describe('the file server’s recognition suite is not silently skipped in CI', () => {
  it('has a database to run against', () => {
    if (process.env.RLS_SUITE_REQUIRED) expect(url).toBeTruthy()
  })
})

describe.skipIf(!url)('an office’s file server, against Postgres', () => {
  useOffice(url)

  describe('a document that came another way', () => {
    const sent = (program: FakeProgram) => program.answered.filter(({ name, arguments: asked }) => name === 'send' && !asked.fingerprint && asked.max_bytes !== 1)

    it('is found by its name and content once its details are open, and nothing leaves the server for it', async () => {
      const { program } = await linked()
      const documentId = await uploaded()
      const same = { state: 'same', modified: '2026-11-20T08:00:00.000Z', likely: null }
      expect(await originNow(ANNA, documentId)).toEqual({ origin: expect.objectContaining({ path: IN_PLANS, at: SECTION, keptBy: 'recognised', versionId: null }), standing: same })
      expect(await originNow(BEN, documentId)).toMatchObject({ standing: same })
      expect(await linksOf(documentId)).toHaveLength(1)
      expect(sent(program)).toEqual([])
      expect(stored.staged()).toBe(0)
      const { entries } = (await service.browseServer(BEN, projectId, { how: 'list', path: '/server/2024_017 Lindengasse/Pläne' })) as { entries: { path: string; in_project?: InProject }[] }
      expect(entries.find(({ path }) => path === SECTION)?.in_project).toEqual({ document_id: documentId, newer: false })
      program.write(IN_PLANS, 'Schnitt A-A, Index D, korrigiert', '2026-12-02T08:00:00.000Z')
      expect(await keep(ANNA, SECTION)).toMatchObject([{ status: 'new_version', documentId }])
    })

    it('is never linked by its name alone, nor to a file the project has as another document', async () => {
      const { program } = await linked()
      const other = await uploaded('S-101_D.pdf', 'Schnitt B-B, Index D')
      expect(await originNow(ANNA, other)).toEqual({ origin: null, standing: null, alike: [{ path: SECTION, modified: '2026-11-20T08:00:00.000Z', newer: false, differs: false }], sawEveryAlike: true })
      expect(program.answered.filter(({ arguments: asked }) => asked.fingerprint), 'both plans of its size are compared').toHaveLength(2)
      const [first] = await keep(ANNA, SECTION)
      const twin = await uploaded()
      expect(twin).not.toBe(first.documentId)
      expect(await originNow(ANNA, twin)).toMatchObject({ origin: null, standing: null })
    })

    it.each([
      ['a linked folder that does not answer', { outcome: 'failed', error: { code: 'timeout', message: 'late' } }],
      ['a folder nobody may open', { outcome: 'completed', result: { files: [], total: 0, complete: false, unopened: ['Plankopf'] } }],
    ] as const)('is not called the same, nor linked, while %s may hold a later one', async (_, answer) => {
      background.on = true
      const { program, serverId } = await linked()
      program.disk.delete(IN_PLANS)
      program.write(`${LINDENGASSE}/_Alt/S-101_D.pdf`, PLAN).write('Projekte/Lindengasse Ausführung/S-101_D.pdf', 'Schnitt A-A, Index E', '2026-12-20T08:00:00.000Z')
      let asked = 0
      program.before = async (call) => {
        if (call.name !== 'glob' || !String(call.arguments.folder).endsWith('Ausführung')) return undefined
        asked += 1
        return answer
      }
      const documentId = await uploaded()
      await connection.linkFolder(ADMIN, projectId, { serverId, folder: 'Projekte/Lindengasse Ausführung' })
      await vi.waitFor(() => expect(asked).toBeGreaterThan(0), { timeout: 12_000, interval: 100 })
      expect(await originNow(ANNA, documentId)).toMatchObject({ origin: { path: `${LINDENGASSE}/_Alt/S-101_D.pdf` }, standing: null })
      expect(await linksOf(documentId)).toEqual([])
      program.before = async () => undefined
      expect(await originNow(ANNA, documentId)).toMatchObject({ standing: { state: 'same', likely: { modified: '2026-12-20T08:00:00.000Z' } } })
    }, 40_000)

    it('takes the newest of several with the same content', async () => {
      const { program } = await linked()
      program.write(`${LINDENGASSE}/Alt/S-101_D.pdf`, PLAN, '2026-10-01T08:00:00.000Z').write(`${LINDENGASSE}/Kopie/S-101_D.pdf`, PLAN, '2026-10-02T08:00:00.000Z').write(`${LINDENGASSE}/Anders/S-101_D.pdf`, 'Schnitt A-A, Index X')
      const documentId = await uploaded()
      expect(await originNow(ANNA, documentId)).toMatchObject({ origin: { path: IN_PLANS }, standing: { state: 'same', likely: null } })
      const looks = program.answered.length
      expect(await originNow(ANNA, documentId)).toMatchObject({ origin: { path: IN_PLANS }, standing: { state: 'same' } })
      expect(program.answered.slice(looks)).toMatchObject([{ name: 'send', arguments: { path: 'Pläne/S-101_D.pdf' } }, { name: 'list', arguments: { path: 'Pläne' } }])
      expect(program.answered[looks].arguments).not.toHaveProperty('fingerprint')
    })

    it('is found by itself after its folder was linked and after it was uploaded, for the documents nobody else sees too', async () => {
      background.on = true
      const { serverId } = await connected()
      const before = await uploaded()
      await execute(sql`UPDATE documents SET screening_outcome = NULL, screened_hash = NULL WHERE id = ${before}`)
      await connection.linkFolder(ADMIN, projectId, { serverId, folder: LINDENGASSE })
      await vi.waitFor(async () => expect(await linksOf(before)).toEqual([{ path: IN_PLANS, kept_by: 'recognised' }]), { timeout: 8_000, interval: 100 })
      const { entries } = (await service.browseServer(BEN, projectId, { how: 'list', path: '/server/2024_017 Lindengasse/Pläne' })) as { entries: object[] }
      expect(entries.filter((entry) => 'in_project' in entry)).toEqual([])
      expect((await refusalOf(originNow(BEN, before))).status).toBe(404)
      const minutes = await uploaded('Protokoll 14.pdf', 'Die Tür T04 wird als EI2 30-C ausgeführt.')
      const { lookSoon } = await import('./recognise')
      await withTenant({ organizationId: ORG, userId: ANNA.userId }, async () => lookSoon(ANNA, projectId, minutes))
      await vi.waitFor(async () => expect(await linksOf(minutes)).toHaveLength(1), { timeout: 8_000, interval: 100 })
      const { manyInOneGo } = await import('./keep-check')
      expect(await manyInOneGo(ANNA, projectId, Array.from({ length: 10 }, (_, at) => `/server/${at}`))).toBeNull()
    }, 30_000)

    it('is not called the same while a later file of its name lies there, however often somebody looks', async () => {
      const { program } = await linked()
      program.disk.delete(IN_PLANS)
      program.write(`${LINDENGASSE}/_Alt/S-101_D.pdf`, PLAN).write(`${LINDENGASSE}/Ausführung/S-101_D.pdf`, 'tragende Wand verschoben', '2026-12-20T08:00:00.000Z')
      const documentId = await uploaded()
      const likely = { path: '/server/2024_017 Lindengasse/Ausführung/S-101_D.pdf', modified: '2026-12-20T08:00:00.000Z', newer: false }
      for (let look = 0; look < 2; look += 1) expect(await originNow(ANNA, documentId)).toMatchObject({ origin: { path: `${LINDENGASSE}/_Alt/S-101_D.pdf` }, standing: { likely } })
      expect(await linksOf(documentId)).toEqual([])
    })

    it('tells nobody who may not look there where its file lies', async () => {
      await linked()
      const documentId = await uploaded()
      expect((await originNow(ANNA, documentId)).origin).toMatchObject({ path: IN_PLANS })
      const { serverOriginOf } = await import('./server-origin')
      const known = (session: AuthorizedSession) => withTenant({ organizationId: ORG, userId: session.userId }, () => serverOriginOf(session, { id: documentId, projectId }))
      expect((await known(ANNA)).serverOrigin).toMatchObject({ path: IN_PLANS })
      const without = sessionOf('user_reader', { featureFlags: [] })
      expect([(await originNow(without, documentId)).origin, (await known(without)).serverOrigin]).toEqual([null, null])
      access.closed = true
      expect([(await originNow(ANNA, documentId)).origin, (await known(ANNA)).serverOrigin]).toEqual([null, null])
    })

    it('is looked for only as long as its folder is linked', async () => {
      background.on = true
      const { program, serverId } = await connected()
      const documents: string[] = []
      for (const at of [1, 2, 3, 4]) {
        program.write(`${LINDENGASSE}/P${at}.pdf`, `Plan ${at}`)
        documents.push(await uploaded(`P${at}.pdf`, `Plan ${at}`))
      }
      await connection.linkFolder(ADMIN, projectId, { serverId, folder: LINDENGASSE })
      const read = () => program.answered.filter(({ arguments: asked }) => asked.fingerprint).length
      program.before = async ({ arguments: asked }) => {
        if (asked.fingerprint) await connection.unlinkFolder(ADMIN, projectId, { serverId, folder: LINDENGASSE })
      }
      await vi.waitFor(() => expect(read()).toBe(1), { timeout: 15_000 })
      await new Promise((resolve) => setTimeout(resolve, 2_000))
      expect(read()).toBe(1)
      expect((await Promise.all(documents.map(linksOf))).flat()).toEqual([])
    }, 40_000)

    it('is found among more than a thousand, and one file is the origin of one document', async () => {
      background.on = true
      const { serverId } = await connected()
      const one = await uploaded()
      await execute(sql`INSERT INTO documents (organization_id, project_id, filename, file_id, file_size, content_hash, collection_name, status, created_by)
        SELECT organization_id, project_id, 'Nur hier ' || n || '.pdf', gen_random_uuid(), 7, 'sha256:' || md5(n::text) || md5(n::text), collection_name, status, created_by FROM documents, generate_series(1, 2100) n WHERE id = ${one}`)
      const twin = await uploaded()
      await execute(sql`UPDATE documents SET filename = 'S-101_D.pdf', collection_name = ${`c_${randomUUID()}`} WHERE id = ${twin}`)
      const minutes = await uploaded('Protokoll 14.pdf', 'Die Tür T04 wird als EI2 30-C ausgeführt.')
      await connection.linkFolder(ADMIN, projectId, { serverId, folder: LINDENGASSE })
      await vi.waitFor(async () => expect((await Promise.all([one, twin, minutes].map(linksOf))).flat()).toHaveLength(2), { timeout: 25_000, interval: 200 })
      await new Promise((resolve) => setTimeout(resolve, 4_000))
      expect([...(await linksOf(one)), ...(await linksOf(twin))]).toHaveLength(1)
      expect(await linksOf(minutes)).toHaveLength(1)
    }, 60_000)

    it('stops being looked for when nobody waits: the others have the server to themselves', async () => {
      const { program } = await linked()
      const documentId = await uploaded()
      let working = 0
      let finish = () => {}
      const finished = new Promise<void>((resolve) => (finish = resolve))
      program.before = async ({ arguments: asked }) => {
        if (!asked.fingerprint) return
        working += 1
        await finished
      }
      const left = new AbortController()
      const looks = Array.from({ length: 8 }, () => originNow(ANNA, documentId, left.signal).catch(() => null))
      await vi.waitFor(() => expect(working).toBe(8), { timeout: 5_000 })
      left.abort()
      await Promise.all(looks)
      expect(await service.browseServer(BEN, projectId, { how: 'list', path: '/server/2024_017 Lindengasse/Pläne' })).toMatchObject({ total: 2 })
      finish()
    }, 30_000)

    it('stays as it is with a program from before fingerprints, a server that is away and a person who may not look there', async () => {
      const { program } = await linked()
      const nothing = { origin: null, standing: null }
      const documentId = await uploaded()
      program.knowsFingerprints = false
      expect(await originNow(ANNA, documentId)).toMatchObject(nothing)
      expect(sent(program)).toEqual([])
      const [{ documentId: kept }] = await keep(ANNA, '/server/2024_017 Lindengasse/Protokoll 14.pdf')
      expect(await originNow(ANNA, kept!)).toMatchObject({ standing: { state: 'same' } })
      program.write(`${LINDENGASSE}/Protokoll 14.pdf`, 'T04 bleibt.', '2026-12-20T08:00:00.000Z')
      expect(await originNow(ANNA, kept!)).toMatchObject({ standing: { state: 'newer', modified: '2026-12-20T08:00:00.000Z' } })
      program.knowsFingerprints = true
      expect(await originNow(sessionOf('user_anna', { featureFlags: [] }), documentId)).toEqual(nothing)
      access.closed = true
      expect(await originNow(ANNA, documentId)).toEqual(nothing)
      access.closed = false
      await program.stop()
      await execute(sql`UPDATE file_servers SET last_seen_at = now() - interval '1 hour'`)
      expect(await originNow(ANNA, documentId)).toEqual({ ...nothing, away: true })
      expect(await originNow(ANNA, kept!)).toMatchObject({ origin: { path: `${LINDENGASSE}/Protokoll 14.pdf` }, standing: null, away: true })
    })

    it('is told of the later index of the very same name, and shown what is merely called alike, wherever they lie and whatever else their names say', async () => {
      const { program } = await linked()
      const at = (name: string) => `/server/2024_017 Lindengasse/04_Ausführung/${name}`
      const write = (name: string, modified: string) => program.write(`${LINDENGASSE}/04_Ausführung/${name}`, name, modified)
      write('LG12_AP_EG_Grundriss_Index_B.pdf', '2026-12-22T08:00:00.000Z')
      write('LG12_AP_EG_Grundriss_Index_C.pdf', '2026-12-19T08:00:00.000Z')
      write('LG12_AP_EG_Grundriss_Index_D.pdf', '2026-12-20T08:00:00.000Z')
      write('LG12_ELT_EG_Elektroplan.pdf', '2026-12-01T08:00:00.000Z')
      write('LG12_ELT_OG_Elektroplan.pdf', '2026-12-01T08:00:00.000Z')
      expect(await originNow(ANNA, await uploaded('EG_Grundriss_Index_C.pdf', 'C'))).toEqual({
        origin: null,
        standing: null,
        alike: [
          { path: at('LG12_AP_EG_Grundriss_Index_D.pdf'), modified: '2026-12-20T08:00:00.000Z', newer: false, differs: true },
          { path: at('LG12_AP_EG_Grundriss_Index_C.pdf'), modified: '2026-12-19T08:00:00.000Z', newer: false, differs: true },
        ],
        sawEveryAlike: true,
      })
      expect((await originNow(ANNA, await uploaded('LG12_AP_EG_Grundriss_Index_A.pdf', 'A'))).alike?.[0]).toEqual({ path: at('LG12_AP_EG_Grundriss_Index_D.pdf'), modified: '2026-12-20T08:00:00.000Z', newer: true, differs: true })
      expect((await originNow(ANNA, await uploaded('EG_Elektro.pdf', 'E'))).alike).toEqual([{ path: at('LG12_ELT_EG_Elektroplan.pdf'), modified: '2026-12-01T08:00:00.000Z', newer: false, differs: true }])
      const { origin, alike } = await originNow(ANNA, await uploaded('Elektroplan_EG.pdf', 'LG12_ELT_EG_Elektroplan.pdf'))
      expect({ at: origin?.at, alike }, 'the same file under another name is where it came from').toEqual({ at: at('LG12_ELT_EG_Elektroplan.pdf'), alike: undefined })
      expect(await originNow(ANNA, await uploaded('Lageplan.pdf', 'L'))).toEqual({ origin: null, standing: null, sawEveryAlike: true })
    })
  })
})
