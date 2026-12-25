/**
 * @vitest-environment node
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { validateSkillFolder } from './folder'

const url = process.env.TEST_DATABASE_URL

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
      for (const name of ['code-mode', 'making-files', 'docx', 'xlsx', 'pptx', 'pdf', 'document-design', 'office-look']) {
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
})
