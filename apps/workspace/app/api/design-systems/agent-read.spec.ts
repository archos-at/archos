// @disk-inputs: shared/document-design/default/**
/**
 * @vitest-environment node
 *
 * `design-system-resolve` and `design-system-get` on the door: an outside agent
 * learns which look the office's files take and reads the real brand default,
 * as the person, through the catalog.
 */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/document-design/repository', () => ({
  findScopedDesignSystemRow: vi.fn(async () => null),
  findDesignSystemRow: vi.fn(async () => null),
  listDesignSystemFiles: vi.fn(async () => new Map()),
}))
vi.mock('@/lib/organizations/repository', () => ({ findOrganization: vi.fn() }))
vi.mock('@/lib/authz/decide', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/authz/decide')>()),
  authorize: vi.fn(),
}))

import { AGENT_KIND } from '@/lib/agent-kind'
import { NotFoundError } from '@/lib/api/errors'
import { authorize } from '@/lib/authz/decide'
import type { Organization } from '@/lib/db/schema/organizations'
import { findOperation } from '@/lib/agent-api/catalog'
import { fromOperationResult, searchOperations } from '@/lib/agent-api/discovery'
import { callOperation } from '@/lib/agent-api/dispatch'
import type { AgentPrincipal } from '@/lib/agent-api/principal'
import { resolveDesignSystem } from '@/lib/document-design/resolve'
import { findOrganization } from '@/lib/organizations/repository'

const DEFAULT_DIR = join(process.cwd(), 'shared', 'document-design', 'default')
const PROJECT = '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b'

const session = {
  userId: 'user-1',
  email: 'test@example.test',
  name: null,
  accessToken: '',
  organizationId: 'org-1',
  organizationMembershipId: 'om-1',
  role: 'member' as const,
  permissions: [],
  featureFlags: null,
}
const outside: AgentPrincipal = { actor: 'external_agent', credential: 'person', clientId: 'c', scopes: [], session }
const agent: AgentPrincipal = { actor: AGENT_KIND, credential: 'turn', clientId: null, scopes: [], session }

function operation(name: string) {
  const op = findOperation(name)
  if (!op) throw new Error(`${name} is not in the catalog`)
  return op
}

function found(principal: AgentPrincipal, query: string): string[] {
  const result = searchOperations({ principal }, { query })
  return (result.structuredContent as { operations: { name: string }[] }).operations.map((op) => op.name)
}

interface Detail {
  id: string
  name: string
  scope: string
  revision: string
  locale: string
  design: { color: Record<string, { value: string; usage: string }>; type: Record<string, unknown> }
  readme: string
  rules: string
  manifest: { locale: string; fonts: { file: string; embed: boolean }[]; lifted: unknown[] }
  files: { path: string; bytes: number; sha256: string; mediaType: string; text?: string }[]
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(findOrganization).mockResolvedValue({ workosOrganizationId: 'org-1', homeCountry: 'DE' } as Organization)
})

describe('an outside agent finds the office’s look on its own', () => {
  it('finds the office’s design-system read and write, and the read first for the words of a read, on both doors', () => {
    for (const principal of [outside, agent]) {
      expect(found(principal, 'design system')).toEqual(expect.arrayContaining(['design-system-get', 'design-system-change']))
      expect(found(principal, 'read the design system')[0]).toBe('design-system-get')
    }
  })

})

describe('design-system-resolve', () => {
  it('answers the brand default for the office, with the revision a run is given and the slots and rules to make a file in', async () => {
    const result = await callOperation(operation('design-system-resolve'), {}, session)
    const internal = await resolveDesignSystem({ organizationId: 'org-1', projectId: null })
    const { name } = JSON.parse(await readFile(join(DEFAULT_DIR, 'manifest.json'), 'utf8')) as { name: string }

    expect(result.status).toBe(200)
    expect(result.body).toEqual({
      designSystem: {
        id: 'platform-default',
        name,
        scope: 'platform',
        revision: internal.revision,
        locale: 'de-DE',
        projectId: null,
        design: JSON.parse(await readFile(join(DEFAULT_DIR, 'design.json'), 'utf8')) as unknown,
        readme: '',
        rules: await readFile(join(DEFAULT_DIR, 'README.md'), 'utf8'),
      },
    })
    expect(authorize).not.toHaveBeenCalled()
  })

  it('answers the same slots and rules as `view: one` of the system it names, whole within the door’s answer', async () => {
    const op = operation('design-system-resolve')
    const result = await callOperation(op, { query: { projectId: PROJECT } }, session)
    const { designSystem: resolved } = result.body as { designSystem: Detail }
    const { designSystem: one } = (await callOperation(operation('design-system-get'), { params: { id: resolved.id } }, session)).body as {
      designSystem: Detail
    }

    expect(resolved.design.color.accent).toEqual({ value: '#c42b1c', usage: expect.stringMatching(/finding/) })
    expect({ design: resolved.design, readme: resolved.readme, rules: resolved.rules }).toEqual({ design: one.design, readme: one.readme, rules: one.rules })
    expect(resolved).not.toHaveProperty('files')
    const onTheDoor = fromOperationResult(op, result)
    const { text } = onTheDoor.content[0] as { text: string }
    expect(text).toContain('design.color.accent: value #c42b1c; usage')
    expect(text).not.toMatch(/^More:/m)
  })

  it('checks the project before it answers for one, and answers nothing for a project the person cannot see', async () => {
    const answered = await callOperation(operation('design-system-resolve'), { query: { projectId: PROJECT } }, session)
    expect(answered.body).toMatchObject({ designSystem: { id: 'platform-default', projectId: PROJECT } })
    expect(authorize).toHaveBeenCalledWith(expect.objectContaining({ organizationId: 'org-1' }), 'project:view', {
      type: 'project',
      id: PROJECT,
    })

    vi.mocked(authorize).mockRejectedValueOnce(new NotFoundError())
    const refused = await callOperation(operation('design-system-resolve'), { query: { projectId: PROJECT } }, session)
    expect(refused.status).toBe(404)
  })
})

describe('design-system-get', () => {
  it('answers the slots with their usage, the rules, the manifest and the compiled files, whole on the door', async () => {
    const op = operation('design-system-get')
    const result = await callOperation(op, { params: { id: 'platform-default' } }, session)
    const { designSystem } = result.body as { designSystem: Detail }

    expect(result.status).toBe(200)
    expect(designSystem).toMatchObject({ id: 'platform-default', scope: 'platform', locale: 'de-DE' })
    expect(designSystem.design.color.accent).toEqual({ value: '#c42b1c', usage: expect.stringMatching(/finding/) })
    expect(designSystem.rules).toBe(await readFile(join(DEFAULT_DIR, 'README.md'), 'utf8'))
    expect(designSystem.manifest.locale).toBe('de-DE')
    expect(designSystem.manifest.fonts.every((font) => font.embed)).toBe(true)

    const byPath = new Map(designSystem.files.map((file) => [file.path, file]))
    expect(byPath.get('build/office-theme.xml')?.text).toBe(await readFile(join(DEFAULT_DIR, 'build', 'office-theme.xml'), 'utf8'))
    expect(byPath.get('build/typst.typ')?.text).toContain('#let accent')
    const largeBuilds = designSystem.files.filter((file) => file.path.startsWith('build/') && file.bytes > 32 * 1024)
    expect(largeBuilds.length).toBeGreaterThan(0)
    expect(largeBuilds.filter((file) => 'text' in file)).toEqual([])
    expect(byPath.get('fonts/GeneralSans-Regular.ttf')).toMatchObject({ mediaType: 'font/ttf' })
    expect(byPath.get('fonts/GeneralSans-Regular.ttf')).not.toHaveProperty('text')

    const onTheDoor = fromOperationResult(op, result)
    expect(onTheDoor.structuredContent).toBeDefined()
    expect((onTheDoor.content[0] as { text: string }).text).toMatch(/^More: call-operation \{.*"answerPage":2\}\}$/m)
  })

  it('answers one file’s bytes by its path, as an attached file the door sends whole', async () => {
    const op = operation('design-system-get')
    const input = { params: { id: 'platform-default' }, query: { path: 'fonts/SourceCodePro-Regular.ttf' } }
    const result = await callOperation(op, input, session)
    const face = await readFile(join(DEFAULT_DIR, 'fonts', 'SourceCodePro-Regular.ttf'))

    expect(result.status).toBe(200)
    expect(result.body).toMatchObject({ binary: true, bytes: face.byteLength, base64: face.toString('base64') })
    const onTheDoor = fromOperationResult(op, result, input)
    expect(onTheDoor.content[1]).toMatchObject({
      type: 'resource',
      resource: { uri: 'workspace://operation/design-system-get/SourceCodePro-Regular.ttf' },
    })
  })

  it('answers 404 for an id no office system has, and for a path the system does not hold', async () => {
    const op = operation('design-system-get')
    expect((await callOperation(op, { params: { id: 'resolved-elsewhere' } }, session)).status).toBe(404)
    const missing = await callOperation(op, { params: { id: 'platform-default' }, query: { path: '../package.json' } }, session)
    expect(missing.status).toBe(404)
  })
})
