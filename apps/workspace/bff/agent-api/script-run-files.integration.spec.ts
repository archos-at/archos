/**
 * @vitest-environment node
 *
 * A script reads files as files, against a REAL Postgres, the real code runner and
 * the real document routes:
 *
 *   task runner:install runner:build
 *   bash scripts/rls-test-db.sh --only bff/agent-api/script-run-files.integration.spec.ts
 *
 * Faked, because it is another service: the file store, which hands back the bytes
 * it was given.
 */

import { type ChildProcess, spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { sql } from 'drizzle-orm'
import ExcelJS from 'exceljs'
import JSZip from 'jszip'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'

const stored = vi.hoisted(() => new Map<string, Uint8Array>())
const PICTURE = vi.hoisted(() =>
  Buffer.from(
    '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
    'base64',
  ),
)

vi.mock('@/lib/files/client', async (original) => {
  const bytesOf = (bytes: Uint8Array, type: string) =>
    new Response(new Blob([bytes as BlobPart]).stream(), { headers: { 'content-type': type, 'content-length': String(bytes.byteLength) } })
  return {
    ...(await original<typeof import('@/lib/files/client')>()),
    files: {
      bytes: async (_organizationId: string, id: string, { form }: { form?: string } = {}) =>
        bytesOf(form === 'original' ? (stored.get(id) as Uint8Array) : new TextEncoder().encode('%PDF-1.7 rendition'), 'application/octet-stream'),
      picture: async () => bytesOf(PICTURE, 'image/jpeg'),
    },
  }
})
vi.mock('./script-run-link', () => ({ RUN_FILE_LINK_SECONDS: 3600, linkRunFile: async () => ({ refused: 'no file store in this spec' }) }))

const RUNNER = resolve(__dirname, '../../../code-runner')
const built = existsSync(join(RUNNER, 'dist/worker.js'))
const url = process.env.TEST_DATABASE_URL

const STAMP = Date.now()
const ORG = `org_runfiles_${STAMP}`
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

const sessionOf = (userId: string): AuthorizedSession => ({
  userId,
  email: `${userId}@example.test`,
  name: null,
  accessToken: '',
  organizationId: ORG,
  organizationMembershipId: `om_${userId}`,
  role: 'member',
  permissions: [],
  featureFlags: null,
})
const ANNA = `user_anna_${STAMP}`
const BERT = `user_bert_${STAMP}`

async function raumbuch(): Promise<Uint8Array> {
  const book = new ExcelJS.Workbook()
  const rooms = book.addWorksheet('Räume')
  rooms.addRow(['Nr', 'Raum', 'Fläche'])
  rooms.addRow(['0.02', 'Küche', 17.77])
  rooms.getCell('A1').font = { bold: true }
  rooms.getCell('C2').numFmt = '0.00 "m²"'
  const sums = book.addWorksheet('Summen')
  sums.getCell('A1').value = { formula: "SUM('Räume'!C2:C99)", result: 17.77 }
  return new Uint8Array(await book.xlsx.writeBuffer())
}

describe('the script-run file suite is not silently skipped in CI', () => {
  it('has a database and a built code runner to run against', () => {
    if (!process.env.RLS_SUITE_REQUIRED) return
    expect(url, 'TEST_DATABASE_URL is unset while RLS_SUITE_REQUIRED is set').toBeTruthy()
    expect(built, 'apps/code-runner is not built: task runner:install runner:build').toBe(true)
  })
})

describe.skipIf(!url || !built)('a script gets a file answer as a file', () => {
  let runner: ChildProcess
  let storage: string
  let runScript: typeof import('./script-run').runScript
  let sheet: string
  let privateSheet: string
  let big: string
  let downloadsOf: (documentId: string) => Promise<number>
  let original: Uint8Array

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    storage = mkdtempSync(join(tmpdir(), 'script-run-files-'))
    runner = spawn('node', [join(RUNNER, 'bin/server.mjs')], {
      env: { ...process.env, PORT: '0', HOST: '127.0.0.1', CODE_RUNNER_SLOTS: '2', CODE_RUNNER_STORAGE_DIR: storage },
      stdio: ['ignore', 'pipe', 'inherit'],
    })
    const port = await new Promise<number>((done, fail) => {
      runner.once('exit', (code) => fail(new Error(`the code runner exited with ${code}`)))
      runner.stdout?.on('data', (chunk) => {
        const found = /"port":(\d+)/.exec(String(chunk))
        if (found) done(Number(found[1]))
      })
    })
    vi.stubEnv('CODE_RUNNER_URL', `http://127.0.0.1:${port}`)

    const { withTenant } = await import('@/lib/db/tenant-context')
    const db = (await import('@/lib/db')).getDb()
    runScript = (await import('./script-run')).runScript
    original = await raumbuch()
    const inTenant = <T>(run: () => PromiseLike<T>) => withTenant({ organizationId: ORG, userId: ANNA }, run)
    await inTenant(() => db.execute(sql`INSERT INTO organizations (workos_organization_id, home_country) VALUES (${ORG}, 'AT')`))
    const insert = async (scope: 'office_shelf' | 'personal', bytes = original): Promise<string> => {
      const fileId = crypto.randomUUID()
      stored.set(fileId, bytes)
      const owner = scope === 'personal' ? ANNA : null
      const rows = await inTenant(() =>
        db.execute(sql`
          INSERT INTO documents (organization_id, scope, owner_user_id, created_by, filename, file_id, collection_name, status, content_type, file_size)
          VALUES (${ORG}, ${scope}, ${owner}, ${ANNA}, 'Raumbuch.xlsx', ${fileId}::uuid, ${`runfiles_${fileId}`}, 'completed', ${XLSX}, ${bytes.byteLength})
          RETURNING id`),
      )
      return String([...(rows as unknown as Iterable<{ id: string }>)][0]?.id)
    }
    sheet = await insert('office_shelf')
    privateSheet = await insert('personal')
    big = await insert('office_shelf', new Uint8Array(30 * 1024 * 1024))
    downloadsOf = async (documentId) => {
      const rows = await inTenant(() =>
        db.execute(sql`SELECT count(*)::int AS n FROM document_access_log WHERE document_id = ${documentId}::uuid AND kind = 'download'`),
      )
      return [...(rows as unknown as Iterable<{ n: number }>)][0]?.n ?? 0
    }
  })

  afterAll(async () => {
    runner?.kill()
    if (storage) rmSync(storage, { recursive: true, force: true })
    const { closeDb } = await import('@/lib/db')
    await closeDb()
  })

  async function run(source: string, input: unknown) {
    const result = await runScript(
      { principal: { actor: 'external_agent', credential: 'person', door: 'office', session: sessionOf(BERT), clientId: null, scopes: [] } },
      { source, input },
    )
    const text = result.content.map((block) => (block.type === 'text' ? block.text : '')).join('\n')
    const answer = result.structuredContent as { value: unknown; files: { path: string }[] }
    const returned = (path: string) => {
      const block = result.content.find((each) => each.type === 'resource' && each.resource.uri.endsWith(path))
      if (block?.type !== 'resource' || !('blob' in block.resource)) throw new Error(`${path} was not returned:\n${text}`)
      return Buffer.from(block.resource.blob, 'base64')
    }
    expect(result.isError, text).toBeUndefined()
    return { value: answer.value, files: answer.files.map((file) => file.path), returned }
  }

  it('opens a stored .xlsx, changes a cell and returns the workbook with the rest of it intact', async () => {
    const { value, files, returned } = await run(
      `import ExcelJS from 'exceljs'
       import { readFile, writeFile } from 'node:fs/promises'
       export default async ({ id }) => {
         const { files: [file] } = await tools.document_get({ view: 'file', id })
         const book = new ExcelJS.Workbook()
         await book.xlsx.load(await readFile(file.path))
         book.getWorksheet('Räume').getCell('C2').value = 18.5
         await writeFile('/workspace/Raumbuch.xlsx', new Uint8Array(await book.xlsx.writeBuffer()))
         return file
       }`,
      { id: sheet },
    )

    expect(value).toEqual({ path: '/workspace/files/1/Raumbuch.xlsx', name: 'Raumbuch.xlsx', mimeType: XLSX, size: original.byteLength })
    expect(files).toEqual(['/workspace/Raumbuch.xlsx'])
    const book = new ExcelJS.Workbook()
    await book.xlsx.load(returned('Raumbuch.xlsx') as unknown as ArrayBuffer)
    const rooms = book.getWorksheet('Räume')
    expect(rooms?.getCell('C2').value).toBe(18.5)
    expect(rooms?.getCell('C2').numFmt).toBe('0.00 "m²"')
    expect(rooms?.getCell('A1').font?.bold).toBe(true)
    expect(book.getWorksheet('Summen')?.getCell('A1').formula).toBe("SUM('Räume'!C2:C99)")
  })

  it('puts a page picture on a slide', async () => {
    const { returned } = await run(
      `import PptxGenJS from 'pptxgenjs'
       import { readFile, writeFile } from 'node:fs/promises'
       export default async ({ id }) => {
         const { files: [page] } = await tools.document_get({ view: 'page-picture', id, page: 1 })
         const deck = new PptxGenJS()
         const bytes = await readFile(page.path)
         deck.addSlide().addImage({ data: page.mimeType + ';base64,' + Buffer.from(bytes).toString('base64'), x: 1, y: 1, w: 4, h: 3 })
         await writeFile('/workspace/Plan.pptx', await deck.write({ outputType: 'uint8array' }))
         return page
       }`,
      { id: sheet },
    )

    const deck = await JSZip.loadAsync(returned('Plan.pptx'))
    const media = Object.values(deck.files).filter((file) => file.name.startsWith('ppt/media/') && !file.dir)
    expect(await Promise.all(media.map((file) => file.async('base64')))).toContain(PICTURE.toString('base64'))
    expect(await deck.file('ppt/slides/slide1.xml')?.async('string')).toContain('<p:pic>')
  })

  it('throws the refusal in the script for a document the caller may not read', async () => {
    const { value, files } = await run(
      `export default async ({ id }) => {
         try {
           await tools.document_get({ view: 'file', id })
           return 'read it'
         } catch (error) {
           return error.message
         }
       }`,
      { id: privateSheet },
    )

    expect(value).toMatch(/^document_get: .*(not found|404)/i)
    expect(files).toEqual([])
  })

  it('records a download for the file it hands over, and none for the one there is no room for', async () => {
    const { value } = await run(
      `export default async ({ id }) => {
         const read = () => tools.document_get({ view: 'file', id }).then(({ files }) => files[0].size, (error) => error.message)
         return Promise.all([read(), read()])
       }`,
      { id: big },
    )

    expect(value).toEqual(expect.arrayContaining([30 * 1024 * 1024, expect.stringContaining('does not fit')]))
    expect(await downloadsOf(big)).toBe(1)
  })
})
