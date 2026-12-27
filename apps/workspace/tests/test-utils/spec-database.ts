// Every Postgres spec file gets its own copy of the migrated database; `scripts/rls-test-db.sh` sets TEST_DATABASE_ADMIN_URL.
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { afterAll, expect, vi } from 'vitest'

const OWN = ['TEST_DATABASE_URL', 'TEST_OWNER_DATABASE_URL']
const DEPLOYMENTS = [['TEST_RELEASE_SOURCE_DATABASE_URL'], ['TEST_RELEASE_TARGET_DATABASE_URL'], ['TEST_CARRY_DATABASE_URL']]

const adminUrl = process.env.TEST_DATABASE_ADMIN_URL
const template = process.env.TEST_DATABASE_TEMPLATE
const spec = expect.getState().testPath
if (adminUrl && template && spec) {
  const source = readFileSync(spec, 'utf8')
  const { default: postgres } = await import('postgres')
  const admin = postgres(adminUrl, { max: 1 })
  const copies: string[] = []
  for (const names of [OWN, ...DEPLOYMENTS.filter(([name]) => source.includes(name))]) {
    const copy = `spec_${randomUUID().replaceAll('-', '')}`
    await admin.unsafe(`CREATE DATABASE ${copy} TEMPLATE ${template} OWNER app_owner`)
    copies.push(copy)
    for (const name of names) {
      const url = process.env[name]
      if (url) vi.stubEnv(name, Object.assign(new URL(url), { pathname: `/${copy}` }).toString())
    }
  }
  afterAll(async () => {
    for (const copy of copies) await admin.unsafe(`DROP DATABASE ${copy} WITH (FORCE)`)
    await admin.end()
  })
}
