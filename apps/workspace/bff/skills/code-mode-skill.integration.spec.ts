/**
 * @vitest-environment node
 */
// @disk-inputs: ../cad-connector/src/cad_connector/command_policy.json
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, parse } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { validateSkillFolder } from './folder'

const url = process.env.TEST_DATABASE_URL
const { commands } = JSON.parse(readFileSync('../cad-connector/src/cad_connector/command_policy.json', 'utf8')) as { commands: Record<string, { access: string }> }
const PROJECT = '11111111-1111-4111-8111-111111111111'
const NAMES_A_COMMAND = new RegExp(`\\b(?:${[...new Set(Object.keys(commands).map((name) => name.split('_')[0]))].join('|')})_[a-z0-9_]+`, 'g')

describe.skipIf(!url)('the skills an agent picks from, against live Postgres', () => {
  beforeAll(() => {
    vi.stubEnv('APP_DATABASE_URL', url)
  })

  afterAll(async () => {
    const { closeDb } = await import('@/lib/db')
    await closeDb()
    vi.unstubAllEnvs()
  })

  it('keep one for scripts and one for files, each a valid folder whose row, SKILL.md and revision agree', async () => {
    const { withPlatformAccess } = await import('@/lib/db/tenant-context')
    const { findPlatformSkillRowByName, listPlatformSkillFiles } = await import('./platform-repository')
    await withPlatformAccess('code-mode skill integration spec', async () => {
      expect(await findPlatformSkillRowByName('execute')).toBeNull()
      for (const name of ['code-mode', 'making-files', 'docx', 'xlsx', 'pptx', 'pdf', 'document-design', 'office-look', 'open-model', 'model-lists', 'office-rooms', 'model-stamps', 'build-up-catalogue', 'plan-revision', 'project-history', 'mail-filing', 'detail-review', 'detail-returns', 'detail-model-match', 'office-server-files']) {
        const row = await findPlatformSkillRowByName(name)
        const files = await listPlatformSkillFiles(row!.id)
        const folder = validateSkillFolder({ name, files: files.map((file) => ({ path: file.path, bytes: file.content })) }, { holder: 'platform' })
        expect({ name, description: folder.description, body: folder.body, metadata: folder.metadata, revision: folder.revision }).toEqual({
          name: row!.name,
          description: row!.description,
          body: row!.body,
          metadata: row!.metadata,
          revision: row!.revision,
        })
        expect(files.map((file) => Buffer.from(file.content).toString('utf8')).join('\n')).not.toMatch(/`execute` skill|\(execute,/)
      }
    })
  })

  it('tell an agent at the door where an answer’s fields are and when a skill is in a run', async () => {
    const { withPlatformAccess } = await import('@/lib/db/tenant-context')
    const { findPlatformSkillRowByName } = await import('./platform-repository')
    await withPlatformAccess('code-mode skill integration spec', async () => {
      expect((await findPlatformSkillRowByName('code-mode'))!.body).toContain('`describe-operation` shows the fields where it can')
      expect((await findPlatformSkillRowByName('making-files'))!.body).toContain('one the source names by that')
    })
  })
  it('name only commands of the open model that a read may run', async () => {
    const { withPlatformAccess } = await import('@/lib/db/tenant-context')
    const { findPlatformSkillRowByName, listPlatformSkillFiles } = await import('./platform-repository')
    await withPlatformAccess('open-model skill integration spec', async () => {
      const files = await listPlatformSkillFiles((await findPlatformSkillRowByName('open-model'))!.id)
      const named = files.flatMap((file) => Buffer.from(file.content).toString('utf8').match(NAMES_A_COMMAND) ?? [])
      expect(named.length).toBeGreaterThan(5)
      expect(named.filter((name) => !['read', 'screen'].includes(commands[name]?.access ?? 'unknown'))).toEqual([])
    })
  })
  it('name only commands the connector lets through: lists read, a room is drawn as a change', async () => {
    const { withPlatformAccess } = await import('@/lib/db/tenant-context')
    const { findPlatformSkillRowByName, listPlatformSkillFiles } = await import('./platform-repository')
    await withPlatformAccess('open model skills integration spec', async () => {
      for (const [name, allowed] of [['model-lists', ['read']], ['office-rooms', ['read', 'change']], ['model-stamps', ['read', 'change']], ['build-up-catalogue', ['read', 'change']], ['plan-revision', ['read']], ['detail-review', ['read', 'change']], ['detail-returns', ['read', 'change']], ['detail-model-match', ['read', 'change']]] as const) {
        const files = await listPlatformSkillFiles((await findPlatformSkillRowByName(name))!.id)
        const named = files.flatMap((file) => Buffer.from(file.content).toString('utf8').match(NAMES_A_COMMAND) ?? [])
        expect(named.length).toBeGreaterThan(3)
        expect(named.filter((command) => !(allowed as readonly string[]).includes(commands[command]?.access ?? 'unknown'))).toEqual([])
      }
    })
  })
  it('leave the open model to judgment: no walk through one building, no answer written ahead or held to a length, no showing on every answer, no view moved unasked', async () => {
    const { withPlatformAccess } = await import('@/lib/db/tenant-context')
    const { findPlatformSkillRowByName, listPlatformSkillFiles } = await import('./platform-repository')
    await withPlatformAccess('open-model skill integration spec', async () => {
      const row = (await findPlatformSkillRowByName('open-model'))!
      const files = await listPlatformSkillFiles(row.id)
      const text = [row.body, ...files.map((file) => Buffer.from(file.content).toString('utf8'))].join('\n')
      expect(text).not.toMatch(/stairwell|Asked what you can do|12 of 17|sunshades|raised sill|Show, then speak|story and ceiling|Rooms follow a moved wall|One or two sentences|out of how many/)
      expect(text).toContain('leaves their selection alone.')
      expect(text).toContain('It moves their view only with `zoom: true`')
    })
  })
  it('work on the office’s server through calls the workspace takes as they stand, all in one script', async () => {
    const { withPlatformAccess } = await import('@/lib/db/tenant-context')
    const { findPlatformSkillRowByName } = await import('./platform-repository')
    const { findDoorOperation } = await import('@/lib/agent-api/catalog')
    const { routeCall } = await import('@/lib/agent-api/variants')
    const { validateOperationInput } = await import('@/lib/agent-api/dispatch')
    const { findBackendOperation } = await import('@/lib/agent-api/backend-operations')
    const { toolArguments } = await import('@/lib/file-server/question')
    const body = await withPlatformAccess('office server skill integration spec', async () => (await findPlatformSkillRowByName('office-server-files'))!.body)
    const script = join(mkdtempSync(join(tmpdir(), 'skill-script-')), 'server.mjs')
    writeFileSync(script, `const tools = globalThis.officeServerTools\n${/```js\n([\s\S]*?)```/.exec(body)![1]!.replace('<project id>', PROJECT)}`)

    const files = [{ path: '/server/2019 Schulzubau/Protokoll 14.pdf' }]
    const asked: Record<string, unknown>[] = []
    vi.stubGlobal('officeServerTools', {
      files_browse: async (input: Record<string, unknown>) => {
        asked.push(input)
        return input.how === 'list' ? { folders: [], total: 0, complete: true } : { files, total: 1, complete: true }
      },
    })
    const answer = await (await import(/* @vite-ignore */ pathToFileURL(script).href)).default()
    vi.unstubAllGlobals()

    expect(Object.keys(answer)).toEqual(['folders', 'plans', 'wording', 'said'])
    expect([...new Set(asked.map(({ how }) => how))]).toEqual(['list', 'glob', 'grep', 'read'])
    const takes = Object.keys(findBackendOperation('files-browse')!.inputSchema.properties ?? {})
    for (const { projectId, how, ...question } of asked) {
      expect(projectId).toBe(PROJECT)
      expect(Object.keys(question).filter((key) => !takes.includes(key))).toEqual([])
      expect(() => toolArguments(how as 'list', question)).not.toThrow()
    }

    const [, keep] = /tools\.document_upload\(\{ (.*?) \}\)/.exec(body)!
    expect(keep).toBe('as: "server", projectId, paths, idempotencyKey')
    const kept: Record<string, unknown> = { as: 'server', projectId: PROJECT, paths: files.map(({ path }) => path), idempotencyKey: 'keep-1' }
    const routed = routeCall(findDoorOperation('document-upload')!, kept)
    expect(routed).not.toHaveProperty('refusal')
    if (!('refusal' in routed)) expect(() => validateOperationInput(routed.op, routed.input)).not.toThrow()
  })
  it('tell a project’s history and file its mails through calls the workspace takes as they stand', async () => {
    const { withPlatformAccess } = await import('@/lib/db/tenant-context')
    const { findPlatformSkillRowByName, listPlatformSkillFiles } = await import('./platform-repository')
    const { findDoorOperation } = await import('@/lib/agent-api/catalog')
    const { routeCall } = await import('@/lib/agent-api/variants')
    const { validateOperationInput } = await import('@/lib/agent-api/dispatch')
    const folder = mkdtempSync(join(tmpdir(), 'skill-scripts-'))
    writeFileSync(join(folder, 'package.json'), '{"type":"module"}')
    const scripts = new Map<string, string>()
    await withPlatformAccess('skill calls integration spec', async () => {
      for (const skill of ['project-history', 'mail-filing']) {
        for (const { path, content } of await listPlatformSkillFiles((await findPlatformSkillRowByName(skill))!.id)) {
          if (!path.startsWith('scripts/')) continue
          const { name, base } = parse(path)
          scripts.set(name, pathToFileURL(join(folder, base)).href)
          writeFileSync(join(folder, base), Buffer.from(content).toString('utf8').replaceAll(`/workspace/skills/${skill}/scripts/`, './'))
        }
      }
    })
    const script = (name: string) => import(/* @vite-ignore */ scripts.get(name)!)

    const asked = new Set<string>()
    const refused: string[] = []
    const check = (name: string, input: Record<string, unknown>) => {
      const real = JSON.parse(JSON.stringify(input), (key, value) => {
        if (/^(documentId|threadId|mailId|partId|mailThreadId|id)$/.test(key)) return `00000000-0000-4000-8000-${String(value).replace(/\D/g, '').padStart(12, '0')}`
        return key === 'projectId' || key === 'shelf' ? PROJECT : value
      })
      asked.add(`${name} ${input.view ?? input.mode ?? input.act ?? ''}`.trim())
      const routed = routeCall(findDoorOperation(name)!, real)
      try {
        if ('refusal' in routed) refused.push(`${name}: ${routed.refusal}`)
        else validateOperationInput(routed.op, routed.input)
      } catch (error) {
        refused.push(`${name}: ${String(error)}`)
      }
    }
    const through = (answer: (name: string, input: Record<string, unknown>) => Promise<unknown>) => (name: string, input: Record<string, unknown>) => {
      check(name, input)
      return answer(name, input)
    }

    const [{ collect }, { chronicle }, project] = await Promise.all([script('record'), script('chronicle'), script('sample-project')])
    await collect(through(project.sampleProject()), { projectId: 'p', asks: ['Attika'] })
    await chronicle(through(project.sampleProject()), { projectId: 'p', ...project.sampleEntries() })
    const [{ filingPlan, waitingMails }, { sampleMailbox }] = await Promise.all([script('filing'), script('sample-mailbox')])
    check('inbound-mail-change', filingPlan(await waitingMails(through(sampleMailbox()), 'p')).change)

    expect(refused).toEqual([])
    expect([...asked].sort()).toEqual([
      'bim-model-list', 'document-find quotes', 'document-list documents', 'document-revision-get list', 'folder-list folders',
      'inbound-mail-change file', 'mail-get held', 'mail-get held-one', 'mail-get parties', 'mail-get thread', 'mail-get threads',
      'mail-topic-get topics', 'project-get decisions', 'project-get findings', 'workspace-search',
    ])
  })
})
