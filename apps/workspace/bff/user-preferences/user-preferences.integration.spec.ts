/**
 * @vitest-environment node
 */

import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'

const url = process.env.TEST_DATABASE_URL

const PERSON = `user_preferences_${Date.now()}`
const SESSION = { organizationId: 'org_preferences', userId: PERSON } as AuthorizedSession

describe.skipIf(!url)('the preferences of one person against live Postgres', () => {
  let service: typeof import('./service')
  let push: typeof import('@/lib/push/service')

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    service = await import('./service')
    push = await import('@/lib/push/service')
  })

  afterAll(async () => {
    const { getDb } = await import('@/lib/db')
    const { withPlatformAccess } = await import('@/lib/db/tenant-context')
    await withPlatformAccess('test teardown', () =>
      getDb().execute(sql`delete from user_preferences where workos_user_id = ${PERSON}`),
    )
    vi.unstubAllEnvs()
  })

  it('keeps every one of several changes made at the same time', async () => {
    const changes = Array.from({ length: 8 }, (_, index) => ({ [`setting${index}`]: index }))
    await Promise.all(changes.map((change) => service.mergeUserPreferences(SESSION, change)))
    expect(await service.getUserPreferences(SESSION)).toEqual(Object.assign({}, ...changes))
  })

  it('keeps the rules of two notification kinds changed at the same time', async () => {
    await Promise.all([
      push.updatePushPreferences(SESSION, { categories: { results: false } }),
      push.updatePushPreferences(SESSION, { categories: { office: false } }),
    ])
    expect((await push.getPushPreferences(SESSION)).categories).toMatchObject({ results: false, office: false })
  })
})
