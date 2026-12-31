/**
 * @vitest-environment node
 */

import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const url = process.env.TEST_DATABASE_URL

const STAMP = Date.now()
const ORG = `org_invited_${STAMP}`
const OTHER = `org_invited_other_${STAMP}`

describe.skipIf(!url)('the projects of an invitation against live Postgres', () => {
  let repository: typeof import('./invitation-projects-repository')
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let insertProject: (name: string) => Promise<string>
  let remove: () => Promise<unknown>

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    repository = await import('./invitation-projects-repository')
    const { getDb } = await import('@/lib/db')
    const context = await import('@/lib/db/tenant-context')
    withTenant = context.withTenant
    const { projects } = await import('@/lib/db/schema/projects')
    insertProject = async (name) => {
      const values = { organizationId: ORG, name, createdBy: 'anna', collectionName: `${name}_${STAMP}` }
      const [row] = await withTenant({ organizationId: ORG }, () => getDb().insert(projects).values(values).returning({ id: projects.id }))
      return row!.id
    }
    remove = () => withTenant({ organizationId: ORG }, () => getDb().execute(sql`delete from projects where organization_id = ${ORG}`))
  })

  afterAll(async () => {
    await remove()
    vi.unstubAllEnvs()
  })

  const inOffice = <T>(work: () => Promise<T>, organizationId = ORG): Promise<T> => withTenant({ organizationId }, work)
  const waiting = async () => (await inOffice(() => repository.listInvitedProjects(ORG))).map(({ projectId, roleSlug }) => ({ projectId, roleSlug }))

  it('keeps the latest role per project, hides it from another office, and ends with the project', async () => {
    const [hang, linde] = [await insertProject('hang'), await insertProject('linde')]
    const row = { organizationId: ORG, invitationId: 'inv_1', invitedBy: 'anna' }
    await inOffice(async () => {
      await repository.saveInvitedProject({ ...row, projectId: hang, roleSlug: 'project-viewer' })
      await repository.saveInvitedProject({ ...row, projectId: hang, roleSlug: 'project-editor' })
      await repository.saveInvitedProject({ ...row, projectId: linde, roleSlug: 'project-viewer' })
    })
    expect(await waiting()).toEqual(
      expect.arrayContaining([
        { projectId: hang, roleSlug: 'project-editor' },
        { projectId: linde, roleSlug: 'project-viewer' },
      ])
    )
    expect(await inOffice(() => repository.listInvitedProjects(ORG), OTHER)).toEqual([])
    await expect(
      inOffice(() => repository.saveInvitedProject({ ...row, organizationId: OTHER, projectId: hang, roleSlug: 'project-admin' }), OTHER)
    ).rejects.toThrow()

    await inOffice(() => repository.deleteInvitedProject({ ...row, projectId: hang }))
    expect(await waiting()).toEqual([{ projectId: linde, roleSlug: 'project-viewer' }])
    await remove()
    expect(await waiting()).toEqual([])
  })

  it('goes with the invitation that replaces an expired one, and ends with one that is withdrawn', async () => {
    const projectId = await insertProject('zubau')
    await inOffice(() => repository.saveInvitedProject({ organizationId: ORG, invitationId: 'inv_old', invitedBy: 'anna', projectId, roleSlug: 'project-editor' }))
    await inOffice(() => repository.moveInvitedProjects(ORG, 'inv_old', 'inv_new'))
    expect(await inOffice(() => repository.listInvitedProjects(ORG))).toMatchObject([{ invitationId: 'inv_new', projectId, invitedBy: 'anna' }])
    await inOffice(() => repository.deleteInvitedProjectsOf(ORG, 'inv_old'))
    expect(await waiting()).toHaveLength(1)
    await inOffice(() => repository.deleteInvitedProjectsOf(ORG, 'inv_new'))
    expect(await waiting()).toEqual([])
  })
})
