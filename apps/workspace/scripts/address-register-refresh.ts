import 'server-only'
import postgres from 'postgres'
import { closeDb } from '@/lib/db'
import { readPlatformSetupRulesetsInForce } from '@/lib/base-knowledge/store/rulesets'
import type { WithPlatform } from '@/lib/site-resolution/import'
import { refreshRegister } from '@/lib/site-resolution/refresh'
import { siteReferenceOf } from '@/lib/site-resolution/registers'
import platformScope from '../workers/platform-scope.js'

function log(step: string, facts: Record<string, unknown> = {}): void {
  // oxlint-disable-next-line no-console -- the Job's log is its report: one JSON line per step
  console.log(JSON.stringify({ at: new Date().toISOString(), addressRegister: step, ...facts }))
}

const messageOf = (error: unknown): string => (error instanceof Error ? `${error.name}: ${error.message}` : String(error))

async function main(): Promise<number> {
  const url = process.env.APP_DATABASE_URL
  if (!url) throw new Error('APP_DATABASE_URL is required.')
  const read = await readPlatformSetupRulesetsInForce('address register refresh')
  if (read.truncated || read.unreadable.length > 0) throw new Error(`The setup records could not be read: ${read.unreadable.join(', ') || 'too many'}.`)
  const registers = Object.values(siteReferenceOf(read.rulesets).registers)
  log('started', { registers: registers.map((register) => register.id) })
  const sql = postgres(url, { max: 1, prepare: false })
  const withPlatform: WithPlatform = (fn) =>
    sql.begin(async (tx) => {
      await platformScope.enterPlatformScope(tx)
      return fn(tx)
    }) as ReturnType<typeof fn>
  let failed = 0
  try {
    for (const register of registers) {
      try {
        const { register: id, ...outcome } = await refreshRegister(withPlatform, register, { today: new Date().toISOString().slice(0, 10) })
        log('finished', { register: id, ...outcome })
      } catch (error) {
        failed += 1
        log('failed', { register: register.id, error: messageOf(error) })
      }
    }
  } finally {
    await sql.end()
  }
  return failed === 0 ? 0 : 1
}

let code = 1
try {
  code = await main()
} catch (error) {
  log('failed', { error: messageOf(error) })
} finally {
  await closeDb().catch(() => undefined)
}
process.exit(code)
