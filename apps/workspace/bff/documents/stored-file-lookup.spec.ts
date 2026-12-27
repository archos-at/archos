/**
 * @vitest-environment node
 */

import { describe, expect, it, vi, beforeEach } from 'vitest'
import { PgDialect } from 'drizzle-orm/pg-core'
import type { SQL } from 'drizzle-orm'

const whereArg = vi.fn()

vi.mock('@/lib/db', () => ({
  getDb: () => ({
    select: () => ({
      from: () => ({
        where: (condition: unknown) => {
          whereArg(condition)
          return { orderBy: () => ({ limit: () => Promise.resolve([]) }), limit: () => Promise.resolve([]) }
        },
      }),
    }),
  }),
}))

vi.mock('@/lib/db/tenant-context', () => ({
  withOptionalTenant: (_org: string | undefined, _why: string, fn: () => unknown) => fn(),
  withTenant: (_scope: unknown, fn: () => unknown) => fn(),
}))

import { findReadableStoredFileById, findStoredFilesByCollectionAndFilename, findUncheckedDocumentOf, listDocumentIdsInCollection } from './repository'
import { documentVisibleTo, screenedFor, SCREENED_ONLY } from './visibility'

const render = (condition: unknown) => new PgDialect().sqlToQuery(condition as SQL)

const occurrences = (text: string, needle: string) => text.split(needle).length - 1

describe('findStoredFilesByCollectionAndFilename', () => {
  beforeEach(() => {
    whereArg.mockReset()
  })

  it('never makes authorship an access rule: an agent-authored file the person may open is read like an upload (#2556)', async () => {
    await findStoredFilesByCollectionAndFilename('proj_abc', 'brandschutz-2026-08-20.pdf')

    expect(whereArg).toHaveBeenCalledTimes(1)
    const query = render(whereArg.mock.calls[0][0])
    expect(query.sql).toContain('"documents"."collection_name" = ')
    expect(query.sql).toContain('"documents"."filename" = ')
    expect(query.sql).not.toContain('"documents"."authored_by" = ')
    const visibility = render(documentVisibleTo(SCREENED_ONLY))
    expect(occurrences(query.sql, '"documents"."authored_by"')).toBe(occurrences(visibility.sql, '"documents"."authored_by"'))
  })

  it("reads the person's own personal-shelf rows when the person is named, and nobody's when not", async () => {
    await findStoredFilesByCollectionAndFilename('personal_org-1__user-1', 'plan.pdf', 'org-1', { userId: 'user-1' })
    await findStoredFilesByCollectionAndFilename('proj_abc', 'plan.pdf')

    const named = render(whereArg.mock.calls[0][0])
    const anonymous = render(whereArg.mock.calls[1][0])
    expect(named.sql).toContain('"documents"."owner_user_id" = ')
    expect(named.params).toContain('user-1')
    expect(anonymous.sql).not.toContain('"documents"."owner_user_id" = ')
    expect(render(documentVisibleTo(screenedFor('user-1'))).params).toContain('user-1')
  })

  it('asks only the live documents of the name, so an archived or binned twin in another folder does not make it ambiguous', async () => {
    await findStoredFilesByCollectionAndFilename('proj_abc', 'Plan.pdf')

    const query = render(whereArg.mock.calls[0][0])
    expect(query.sql).toContain('"documents"."lifecycle" = ')
    expect(query.params).toContain('active')
    expect(query.sql).toContain('bin_folder.deleted_at IS NOT NULL')
  })

  it('still narrows by organization when the caller can supply one', async () => {
    await findStoredFilesByCollectionAndFilename('archiv_org-1', 'plan.pdf', 'org-1')

    const query = render(whereArg.mock.calls[0][0])
    expect(query.sql).toContain('"documents"."organization_id" = ')
    expect(query.params).toContain('org-1')
  })
})

describe('findReadableStoredFileById', () => {
  beforeEach(() => {
    whereArg.mockReset()
  })

  it('addresses the row by id inside its collection, as a screened, live document outside the bin, whoever wrote it', async () => {
    await findReadableStoredFileById('4f9c1d2e-3b4a-4c5d-8e6f-7a8b9c0d1e2f', 'proj_abc', 'org-1')

    const query = render(whereArg.mock.calls[0][0])
    expect(query.sql).toContain('"documents"."id" = ')
    expect(query.sql).toContain('"documents"."collection_name" = ')
    expect(query.sql).not.toContain('"documents"."authored_by" = ')
    expect(query.sql).toContain('"documents"."organization_id" = ')
    expect(query.sql).toContain('"documents"."lifecycle" = ')
    expect(query.sql).toContain('bin_folder.deleted_at IS NOT NULL')
    expect(query.sql).not.toContain('"documents"."filename" = ')
    expect(query.params).toEqual(expect.arrayContaining(['4f9c1d2e-3b4a-4c5d-8e6f-7a8b9c0d1e2f', 'proj_abc', 'org-1', 'active', 'quarantined']))
  })
})

describe('findUncheckedDocumentOf', () => {
  beforeEach(() => {
    whereArg.mockReset()
  })

  it("asks only for the person's own live upload in the collection and the organization", async () => {
    await findUncheckedDocumentOf('user-1', { filename: 'Plan.dxf' }, 's_conv', 'org-1')

    const query = render(whereArg.mock.calls[0][0])
    expect(query.sql).toMatch(/"documents"\."filename" = \$\d+ and "documents"\."created_by" = /)
    expect(query.sql).toContain('"documents"."collection_name" = ')
    expect(query.sql).toContain('"documents"."organization_id" = ')
    expect(query.sql).toContain('"documents"."lifecycle" = ')
    expect(query.sql).toContain('bin_folder.deleted_at IS NOT NULL')
    expect(query.params).toEqual(expect.arrayContaining(['Plan.dxf', 'user-1', 's_conv', 'org-1', 'active']))
  })
})

describe('listDocumentIdsInCollection', () => {
  beforeEach(() => {
    whereArg.mockReset()
  })

  it('lists the rows that can own chunks: what a person uploaded and what the indexed agent producers filed', async () => {
    await listDocumentIdsInCollection('proj_abc')

    const query = render(whereArg.mock.calls[0][0])
    expect(query.sql).toContain('"documents"."collection_name" = ')
    expect(query.sql).toContain('"documents"."authored_by" = ')
    expect(query.sql).toContain('"documents"."authored_by_producer" in ')
    expect(query.params).toEqual(expect.arrayContaining(['proj_abc', 'user', 'agent_document', 'agent_file']))
    expect(query.sql).not.toContain('"documents"."organization_id" = ')
  })

  it('narrows by organization when the caller supplies one', async () => {
    await listDocumentIdsInCollection('personal_org-1', 'org-1')

    expect(render(whereArg.mock.calls[0][0]).params).toContain('org-1')
  })
})
