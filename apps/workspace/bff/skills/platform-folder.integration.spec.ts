/**
 * @vitest-environment node
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const url = process.env.TEST_DATABASE_URL
const RUN = Date.now().toString(36)
const actor = { userId: 'user_owner', email: 'owner@example.test' }

describe.skipIf(!url)('a platform skill as a folder, against live Postgres (ADR-0206)', () => {
  beforeAll(() => {
    vi.stubEnv('APP_DATABASE_URL', url)
  })

  afterAll(async () => {
    const { closeDb } = await import('@/lib/db')
    await closeDb()
  })

  async function asPlatform<T>(fn: () => Promise<T>): Promise<T> {
    const { withPlatformAccess } = await import('@/lib/db/tenant-context')
    return withPlatformAccess('platform-folder integration spec', fn)
  }

  async function auditActions(skillId: string): Promise<string[]> {
    const { getDb } = await import('@/lib/db')
    const { platformSkillAudit } = await import('@/lib/db/schema/platform-skills')
    const { asc, eq } = await import('drizzle-orm')
    const rows = await getDb()
      .select({ action: platformSkillAudit.action, actorEmail: platformSkillAudit.actorEmail })
      .from(platformSkillAudit)
      .where(eq(platformSkillAudit.skillId, skillId))
      .orderBy(asc(platformSkillAudit.createdAt))
    expect(rows.every((row) => row.actorEmail === actor.email)).toBe(true)
    return rows.map((row) => row.action)
  }

  it('writes the folder in one transaction, refuses a stale revision, serves it by revision and audits each write', async () => {
    const service = await import('./platform-service')
    const { resolveSkillsForAgent } = await import('./service')
    const name = `folder-check-${RUN}`

    await asPlatform(async () => {
      const { skill } = await service.createPlatformSkill({ name, description: 'A folder.', body: 'Read the list.' }, actor)
      expect(skill.revision).toMatch(/^[0-9a-f]{64}$/)

      const files = [
        { path: 'SKILL.md', text: `---\nname: ${name}\ndescription: A folder.\n---\n\nRead [the list](references/list.md).\n` },
        { path: 'references/list.md', text: '- one' },
        { path: 'assets/a.bin', base64: Buffer.from([0, 1, 2]).toString('base64') },
      ]
      const { skill: written } = await service.putPlatformSkillFiles(skill.id, { revision: skill.revision, files }, actor)
      expect(written.body).toBe('Read [the list](references/list.md).')
      await expect(
        service.putPlatformSkillFiles(skill.id, { revision: skill.revision, files }, actor),
      ).rejects.toMatchObject({ status: 409 })

      const { skill: read } = await service.getPlatformSkill(skill.id)
      expect(read.files.map(({ path, isText }) => [path, isText])).toEqual([
        ['SKILL.md', true],
        ['assets/a.bin', false],
        ['references/list.md', true],
      ])

      await expect(service.readPublishedSkillFiles(skill.id, written.revision)).rejects.toMatchObject({ status: 404 })
      await service.updatePlatformSkill(skill.id, { published: true, delivery: 'always' }, actor)
      const served = await service.readPublishedSkillFiles(skill.id, written.revision)
      expect(served.files.map(({ path }) => path)).toEqual(['SKILL.md', 'assets/a.bin', 'references/list.md'])

      const { skills } = await resolveSkillsForAgent(null)
      expect(skills.find((resolved) => resolved.name === name)).toMatchObject({
        id: skill.id,
        delivery: 'always',
        revision: written.revision,
        files: expect.arrayContaining([expect.objectContaining({ path: 'assets/a.bin', is_text: false })]),
      })

      await expect(service.updatePlatformSkill(skill.id, { name: `${name}-x` }, actor)).rejects.toMatchObject({ status: 409 })
      expect(await auditActions(skill.id)).toEqual(['create', 'files', 'publish'])

      await service.deletePlatformSkill(skill.id, actor)
      expect(await auditActions(skill.id)).toEqual(['create', 'files', 'publish', 'delete'])
    })
  })
})
