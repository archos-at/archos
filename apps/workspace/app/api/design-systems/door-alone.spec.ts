// @disk-inputs: shared/document-design/default/**
/**
 * @vitest-environment node
 *
 * An outside agent with no screen gives the office a design system,
 * has a proposal refused with the compiler's reasons, changes it, puts a face,
 * gives a project its own, and sees a door read and a run take one revision,
 * through callOperation only. The tables are an in-memory stand-in for the
 * repository; everything above it runs as built.
 */
import { createHash, randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const tables = vi.hoisted(() => ({
  rows: new Map<string, Record<string, unknown>>(),
  files: new Map<string, Map<string, Uint8Array>>(),
}))

vi.mock('@/lib/document-design/repository', async () => {
  const { ConflictError } = await import('@/lib/api/errors')
  type Row = Record<string, unknown> & { id: string; organizationId: string; scope: string; projectId: string | null; revision: string }
  type Write = { source: Map<string, Uint8Array>; removedSource?: string[]; compiled: Map<string, Uint8Array> }
  const rowsOf = (organizationId: string) => [...tables.rows.values()].filter((row) => row.organizationId === organizationId) as Row[]
  const writeFiles = (id: string, write: Write) => {
    const held = new Map([...(tables.files.get(id) ?? new Map<string, Uint8Array>())].filter(([path]) => path !== 'manifest.json' && !path.startsWith('build/')))
    for (const path of write.removedSource ?? []) held.delete(path)
    tables.files.set(id, new Map([...held, ...write.source, ...write.compiled]))
  }
  return {
    listDesignSystemRows: async (organizationId: string) => rowsOf(organizationId),
    findDesignSystemRow: async (organizationId: string, id: string) => rowsOf(organizationId).find((row) => row.id === id) ?? null,
    findScopedDesignSystemRow: async (organizationId: string, projectId: string | null) =>
      rowsOf(organizationId).find((row) => (projectId ? row.projectId === projectId : row.scope === 'organization')) ?? null,
    listDesignSystemFiles: async (organizationId: string, id: string) =>
      tables.rows.get(id)?.organizationId === organizationId ? new Map(tables.files.get(id)) : new Map(),
    insertDesignSystem: async (organizationId: string, values: Row, write: Write, replacing: string | null = null) => {
      if (replacing) tables.rows.delete(replacing)
      if (rowsOf(organizationId).some((row) => row.scope === values.scope && row.projectId === values.projectId)) {
        throw new ConflictError('already held')
      }
      const row = { ...values, id: randomUUID(), organizationId, createdAt: new Date(), updatedAt: new Date() }
      tables.rows.set(row.id, row)
      writeFiles(row.id, write)
      return row
    },
    updateDesignSystem: async (organizationId: string, id: string, expected: string, values: Row, write: Write) => {
      const row = rowsOf(organizationId).find((held) => held.id === id)
      if (!row || row.revision !== expected) throw new ConflictError('changed')
      const updated = { ...row, ...values, updatedAt: new Date() }
      tables.rows.set(id, updated)
      writeFiles(id, write)
      return updated
    },
    deleteDesignSystemRow: async (organizationId: string, id: string) =>
      tables.rows.get(id)?.organizationId === organizationId && tables.rows.delete(id) && tables.files.delete(id),
  }
})
vi.mock('@/lib/organizations/repository', () => ({ findOrganization: vi.fn() }))
vi.mock('@/lib/authz/decide', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/authz/decide')>()
  const { NotFoundError } = await import('@/lib/api/errors')
  const unseen = '0d7f3c1e-0000-4000-8000-00000000dead'
  const authorize: typeof original.authorize = async (session, permission, resource) => {
    if (!resource) return original.authorize(session, permission)
    if (resource.id === unseen) throw new NotFoundError()
    return { allowed: true, rule: 'resource-role', permission, tier: 'project', resource }
  }
  return {
    ...original,
    authorize: vi.fn(authorize),
    can: vi.fn(async (...args: Parameters<typeof original.can>) => authorize(...args).then(() => true, () => false)),
  }
})

import { findOperation } from '@/lib/agent-api/catalog'
import { callOperation } from '@/lib/agent-api/dispatch'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { Organization } from '@/lib/db/schema/organizations'
import { findOrganization } from '@/lib/organizations/repository'
import { buildRequestContextEnvelope, REQUEST_CONTEXT_HEADER_NAMES } from '@/lib/request-context'
import { GET as internalDesignSystem } from '@/app/api/internal/design-system/route'

const DEFAULT_DIR = join(process.cwd(), 'shared', 'document-design', 'default')
const PROJECT = '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b'
const UNSEEN_PROJECT = '0d7f3c1e-0000-4000-8000-00000000dead'
const CONVERSATION = '0b9c1f7e-6a2d-4c55-9f0e-2d7c8a1b3e4f'
const SECRET = 'internal-token-for-door-alone' // pragma: allowlist secret
const OFFICE_FACE = 'fonts/OfficeMono-Regular.ttf'

const member: AuthorizedSession = {
  userId: 'user-1',
  email: 'test@example.test',
  name: null,
  accessToken: '',
  organizationId: 'org-1',
  organizationMembershipId: 'om-1',
  role: 'member',
  permissions: [],
  featureFlags: null,
}
const designer: AuthorizedSession = { ...member, userId: 'user-2', permissions: ['org:design-systems:manage'] }

type Design = { name: string; color: Record<string, { value: string; usage: string }>; type: Record<string, Record<string, unknown>> }
type Saved = { id: string; name: string; scope: string; projectId: string | null; revision: string; unusedFiles: string[] }

function operation(name: string) {
  const op = findOperation(name)
  if (!op) throw new Error(`${name} is not in the catalog`)
  return op
}

async function call(name: string, input: Record<string, unknown>, session: AuthorizedSession = designer) {
  return callOperation(operation(name), { idempotencyKey: randomUUID(), ...input }, session)
}

async function brandDesign(): Promise<Design> {
  return JSON.parse(await readFile(join(DEFAULT_DIR, 'design.json'), 'utf8')) as Design
}

async function runFolder(projectId: string | null) {
  const { header, signature } = buildRequestContextEnvelope(
    { organizationId: 'org-1', userId: 'user-2', projectId, conversationId: CONVERSATION, collectionScope: [], issuedAt: Date.now() },
    SECRET,
  )
  const response = await internalDesignSystem(
    new Request(`https://example.test/api/internal/design-system?conversation_id=${CONVERSATION}`, {
      headers: {
        'x-internal-token': SECRET,
        [REQUEST_CONTEXT_HEADER_NAMES.REQUEST_CONTEXT]: header,
        [REQUEST_CONTEXT_HEADER_NAMES.REQUEST_CONTEXT_SIG]: signature ?? '',
      },
    }),
  )
  return (await response.json()) as { name: string; scope: string; revision: string; files: { path: string; base64: string }[] }
}

beforeEach(() => {
  tables.rows.clear()
  tables.files.clear()
  vi.stubEnv('INTERNAL_API_TOKEN', SECRET)
  vi.mocked(findOrganization).mockResolvedValue({ workosOrganizationId: 'org-1', homeCountry: 'DE' } as Organization)
})

describe('an outside agent gives the office its look through the door alone', () => {
  it('creates, is refused with the compiler’s reasons, changes, puts a face, gives a project its own, and deletes it', async () => {
    const refusedForMember = await call('design-system-create', { body: { name: 'Büro Weiss' } }, member)
    expect(refusedForMember.status).toBe(403)

    const created = await call('design-system-create', { body: { name: 'Büro Weiss' } })
    expect(created.status).toBe(201)
    const office = (created.body as { designSystem: Saved }).designSystem
    expect(office).toMatchObject({ name: 'Büro Weiss', scope: 'organization', projectId: null })
    expect((await call('design-system-create', { body: { name: 'Zweites' } })).status).toBe(409)

    const listed = (await call('design-system-list', {}, member)).body as { designSystems: { id: string; scope: string }[] }
    expect(listed.designSystems.map((system) => [system.id, system.scope])).toEqual([
      [office.id, 'organization'],
      ['platform-default', 'platform'],
    ])

    const design = await brandDesign()
    const pale = { ...design, color: { ...design.color, text: { value: '#bbbbbb', usage: 'Running text.' } } }
    const check = await call('design-system-check', { body: { design: pale, from: office.id } }, member)
    expect(check.status).toBe(200)
    expect(check.body).toMatchObject({ accepted: false })
    expect((check.body as { problems: string[] }).problems.join('\n')).toMatch(/color\.text #bbbbbb reaches .*:1 against paper .*4\.5:1/)

    const refusedUpdate = await call('design-system-update', { params: { id: office.id }, body: { design: pale } })
    expect(refusedUpdate.status).toBe(422)
    expect(JSON.stringify(refusedUpdate.body)).toContain('color.text #bbbbbb')

    const darker = { ...design, name: 'Büro Weiss', color: { ...design.color, accent: { value: '#1f4e8c', usage: 'A finding.' } } }
    expect((await call('design-system-check', { body: { design: darker, from: office.id } }, member)).body).toMatchObject({ accepted: true })
    const updated = await call('design-system-update', { params: { id: office.id }, body: { design: darker } })
    expect(updated.status).toBe(200)
    expect((updated.body as { designSystem: Saved }).designSystem.revision).not.toBe(office.revision)

    const late = await call('design-system-update', { params: { id: office.id }, body: { design, revision: office.revision } })
    expect(late.status).toBe(409)
    const { revision } = (updated.body as { designSystem: Saved }).designSystem
    expect((await call('design-system-update', { params: { id: office.id }, body: { design: darker, revision } })).status).toBe(200)

    const face = await readFile(join(DEFAULT_DIR, 'fonts', 'SourceCodePro-Regular.ttf'))
    const put = await call('design-system-file-put', {
      params: { id: office.id, path: OFFICE_FACE },
      body: { contentBase64: face.toString('base64') },
    })
    expect(put.status).toBe(200)
    expect((put.body as { designSystem: Saved }).designSystem.unusedFiles).toEqual([OFFICE_FACE])

    const unconfirmed = { name: 'Office licence', text: null, embed: false }
    const named = { ...darker, type: { ...darker.type, mono: { ...darker.type.mono, files: { 400: OFFICE_FACE }, licence: unconfirmed } } }
    const withFace = await call('design-system-update', { params: { id: office.id }, body: { design: named } })
    expect(withFace.status).toBe(200)
    expect((withFace.body as { designSystem: Saved }).designSystem.unusedFiles).toEqual(['fonts/SourceCodePro-Regular.ttf'])

    const read = (await call('design-system-get', { params: { id: office.id } }, member)).body as {
      designSystem: { files: { path: string }[]; manifest: { fonts: { file: string; embed: boolean }[] } }
    }
    const paths = read.designSystem.files.map((file) => file.path)
    expect(read.designSystem.manifest.fonts).toContainEqual(expect.objectContaining({ file: OFFICE_FACE, embed: false }))
    expect(paths).not.toContain(OFFICE_FACE)
    expect(paths.some((path) => path.startsWith('build/fonts/'))).toBe(true)
    const faceRead = await call('design-system-get', { params: { id: office.id }, query: { path: OFFICE_FACE } }, member)
    expect(faceRead.status).toBe(404)

    const refusedSet = await call('project-design-system-set', { params: { id: UNSEEN_PROJECT }, body: { designSystemId: office.id } })
    expect(refusedSet.status).toBe(404)
    const set = await call('project-design-system-set', { params: { id: PROJECT }, body: { designSystemId: office.id } })
    expect(set.status).toBe(200)
    const own = (set.body as { designSystem: Saved }).designSystem
    expect(own).toMatchObject({ scope: 'project', projectId: PROJECT, name: 'Büro Weiss' })

    const resolved = (await call('design-system-resolve', { query: { projectId: PROJECT } }, member)).body as {
      designSystem: { id: string; scope: string; revision: string }
    }
    expect(resolved.designSystem).toMatchObject({ id: own.id, scope: 'project', revision: own.revision })
    const run = await runFolder(PROJECT)
    expect(run).toMatchObject({ name: 'Büro Weiss', scope: 'project', revision: own.revision })
    expect(run.files.map((file) => file.path)).not.toContain(OFFICE_FACE)
    const manifest = JSON.parse(Buffer.from(run.files.find((file) => file.path === 'manifest.json')?.base64 ?? '', 'base64').toString('utf8'))
    expect(manifest).toMatchObject({ scope: 'project', locale: 'de-DE' })

    const officeRun = await runFolder(null)
    expect(officeRun).toMatchObject({ scope: 'organization' })
    expect(officeRun.revision).not.toBe(run.revision)

    expect((await call('design-system-delete', { params: { id: own.id } })).status).toBe(200)
    const fallen = (await call('design-system-resolve', { query: { projectId: PROJECT } }, member)).body as {
      designSystem: { id: string; scope: string; revision: string }
    }
    expect(fallen.designSystem).toMatchObject({ id: office.id, scope: 'organization', revision: officeRun.revision })
    expect((await runFolder(PROJECT)).revision).toBe(officeRun.revision)
  })

  it('gives a new accent a pale ground of itself, unless the same change sets the ground', async () => {
    const groundOf = async (id: string) => {
      const read = (await call('design-system-get', { params: { id } }, member)).body as { designSystem: { design: Design } }
      return read.designSystem.design.color.accentSoft.value
    }
    const design = await brandDesign()
    const office = (await call('design-system-create', { body: { name: 'Büro Weiss' } })).body as { designSystem: Saved }
    const { id } = office.designSystem
    expect(await groundOf(id)).toBe('#fbe9e6')

    const blue = { ...design, color: { ...design.color, accent: { value: '#1d4ed8', usage: 'A finding.' } } }
    expect((await call('design-system-update', { params: { id }, body: { design: blue } })).status).toBe(200)
    expect(await groundOf(id)).toBe('#e8edfb')

    const teal = {
      ...design,
      color: { ...design.color, accent: { value: '#0f766e', usage: 'A finding.' }, accentSoft: { value: '#eef6f5', usage: 'Under a finding.' } },
    }
    expect((await call('design-system-update', { params: { id }, body: { design: teal } })).status).toBe(200)
    expect(await groundOf(id)).toBe('#eef6f5')

    const project = await call('design-system-create', { body: { projectId: PROJECT, design: blue } })
    expect(project.status).toBe(201)
    expect(await groundOf((project.body as { designSystem: Saved }).designSystem.id)).toBe('#e8edfb')
  })

  it('takes one choice of the design language and keeps the others, each colour saying what it is now for', async () => {
    const created = (await call('design-system-create', { body: { name: 'Büro Weiss' } })).body as { designSystem: Saved }
    const { id } = created.designSystem
    const read = async () => (await call('design-system-get', { params: { id } }, member)).body as { designSystem: { design: Design & { language: Record<string, string> } } }
    const { design } = (await read()).designSystem
    const change = (language: unknown) => call('design-system-update', { params: { id }, body: { design: { ...design, language } } })
    expect((await change({ accent: 'titles', align: 'center' })).status).toBe(200)
    expect((await change({ tables: 'grid' })).status).toBe(200)
    const after = (await read()).designSystem.design
    expect(after.language).toMatchObject({ accent: 'titles', align: 'center', tables: 'grid', titles: 'quiet' })
    expect(after.color.accent.usage).toContain('Titles and headings')
    expect((await change(null)).status).toBe(422)
  })

  it('refuses a file outside the folders, removes a file no slot names, and refuses one a slot still names', async () => {
    const created = await call('design-system-create', { body: { projectId: PROJECT, name: 'Wettbewerb' } })
    const system = (created.body as { designSystem: Saved }).designSystem
    expect(system).toMatchObject({ scope: 'project', projectId: PROJECT })

    const outside = await call('design-system-file-put', {
      params: { id: system.id, path: 'notes/office.pdf' },
      body: { contentBase64: Buffer.from('body{}').toString('base64') },
    })
    expect(outside.status).toBe(400)

    const logo = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')
    const put = await call('design-system-file-put', { params: { id: system.id, path: 'assets/logo.svg' }, body: { contentBase64: logo.toString('base64') } })
    expect(put.status).toBe(200)
    expect((await call('design-system-file-delete', { params: { id: system.id, path: 'assets/logo.svg' } })).status).toBe(200)

    const named = await call('design-system-file-delete', { params: { id: system.id, path: 'fonts/SourceCodePro-Regular.ttf' } })
    expect(named.status).toBe(422)
    expect(JSON.stringify(named.body)).toContain('fonts/SourceCodePro-Regular.ttf is not in the design system')

    const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
    const stored = tables.files.get(system.id)?.get('fonts/SourceCodePro-Regular.ttf')
    expect(stored && sha(stored)).toBe(sha(await readFile(join(DEFAULT_DIR, 'fonts', 'SourceCodePro-Regular.ttf'))))

    const hidden = await call('design-system-create', { body: { projectId: UNSEEN_PROJECT, name: 'Fremd' } })
    expect(hidden.status).toBe(404)
    expect((await call('design-system-get', { params: { id: system.id } }, member)).status).toBe(200)
  })
})
