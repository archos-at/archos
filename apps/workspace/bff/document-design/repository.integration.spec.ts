/**
 * @vitest-environment node
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const url = process.env.TEST_DATABASE_URL
const RUN = Date.now().toString(36)
const ORG_A = `org_design_a_${RUN}`
const ORG_B = `org_design_b_${RUN}`
const REVISION = 'a'.repeat(64)
const NEXT = 'b'.repeat(64)

describe.skipIf(!url)('design systems against live Postgres', () => {
  let projectId = ''

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    const { getDb } = await import('@/lib/db')
    const { withPlatformAccess } = await import('@/lib/db/tenant-context')
    const { sql } = await import('drizzle-orm')
    projectId = await withPlatformAccess(
      'design-system integration spec seeds its offices',
      async () => {
        for (const org of [ORG_A, ORG_B]) {
          await getDb().execute(
            sql`insert into organizations (workos_organization_id, display_name) values (${org}, ${org}) on conflict do nothing`
          )
        }
        const rows = await getDb().execute<{ id: string }>(
          sql`insert into projects (organization_id, name, created_by, collection_name) values (${ORG_A}, 'Wettbewerb', 'user_design', ${`coll_design_${RUN}`}) returning id`
        )
        return String((rows as unknown as { id: string }[])[0]?.id)
      }
    )
  })

  afterAll(async () => {
    const { closeDb } = await import('@/lib/db')
    await closeDb()
  })

  const values = (scope: 'organization' | 'project', project: string | null) => ({
    scope,
    projectId: project,
    name: 'Büro',
    revision: REVISION,
    design: { schema: 1, name: 'Büro' },
    readme: 'Rules.',
    createdBy: 'user_design',
    updatedBy: 'user_design',
  })

  const write = (font: string) => ({
    source: new Map([['fonts/Office.ttf', new TextEncoder().encode(font)]]),
    compiled: new Map([
      ['manifest.json', new TextEncoder().encode('{}')],
      ['build/typst.typ', new TextEncoder().encode('#let x = 1')],
    ]),
  })

  it('keeps an office’s system and files to that office, one per office, and refuses a stale revision', async () => {
    const repository = await import('./repository')
    const office = await repository.insertDesignSystem(
      ORG_A,
      values('organization', null),
      write('one')
    )

    expect([...(await repository.listDesignSystemFiles(ORG_A, office.id)).keys()]).toEqual([
      'build/typst.typ',
      'fonts/Office.ttf',
      'manifest.json',
    ])
    expect(await repository.findDesignSystemRow(ORG_B, office.id)).toBeNull()
    expect((await repository.listDesignSystemFiles(ORG_B, office.id)).size).toBe(0)
    expect(await repository.findScopedDesignSystemRow(ORG_B, null)).toBeNull()
    await expect(
      repository.insertDesignSystem(ORG_A, values('organization', null), write('two'))
    ).rejects.toMatchObject({ status: 409 })

    await repository.updateDesignSystem(
      ORG_A,
      office.id,
      REVISION,
      { ...values('organization', null), revision: NEXT },
      {
        source: new Map(),
        removedSource: ['fonts/Office.ttf'],
        compiled: new Map([['manifest.json', new TextEncoder().encode('{"a":1}')]]),
      }
    )
    expect([...(await repository.listDesignSystemFiles(ORG_A, office.id)).keys()]).toEqual([
      'manifest.json',
    ])
    await expect(
      repository.updateDesignSystem(
        ORG_A,
        office.id,
        REVISION,
        values('organization', null),
        write('three')
      )
    ).rejects.toMatchObject({ status: 409 })
    await expect(repository.deleteDesignSystemRow(ORG_B, office.id)).resolves.toBe(false)
    await expect(repository.deleteDesignSystemRow(ORG_A, office.id)).resolves.toBe(true)
  })

  it('holds one system per project, of that project’s own office only', async () => {
    const repository = await import('./repository')
    const own = await repository.insertDesignSystem(
      ORG_A,
      values('project', projectId),
      write('own')
    )
    expect((await repository.findScopedDesignSystemRow(ORG_A, projectId))?.id).toBe(own.id)

    const replaced = await repository.insertDesignSystem(
      ORG_A,
      values('project', projectId),
      write('copy'),
      own.id
    )
    expect(await repository.findDesignSystemRow(ORG_A, own.id)).toBeNull()
    expect((await repository.findScopedDesignSystemRow(ORG_A, projectId))?.id).toBe(replaced.id)

    await expect(
      repository.insertDesignSystem(ORG_B, values('project', projectId), write('foreign'))
    ).rejects.toThrow()
  })
})
