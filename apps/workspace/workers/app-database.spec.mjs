/**
 * @vitest-environment node
 */
import { spawnSync } from 'node:child_process'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { createSql } from './app-database.js'

describe('createSql', () => {
  it('refuses to start without the app database', () => {
    expect(() => createSql({})).toThrow('APP_DATABASE_URL is not defined')
  })

  it('builds a client without prepared statements, like the BFF behind its transaction pooler (ADR-0083)', async () => {
    const sql = createSql({ APP_DATABASE_URL: 'postgres://app_rw@127.0.0.1:1/app' })

    expect(sql.options.prepare).toBe(false)
    await sql.end()
  })

  it('loads under plain node, as the purger does, though postgres ships as an ES module only', () => {
    const probe = "process.stdout.write(typeof require('./app-database.js').createSql)"
    const node = spawnSync('node', ['-e', probe], { cwd: dirname(fileURLToPath(import.meta.url)), encoding: 'utf8' })

    expect(node.stderr).toBe('')
    expect(node.stdout).toBe('function')
  })
})
