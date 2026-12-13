/**
 * @vitest-environment node
 */
import { mkdtempSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { createPurger } from './index.js'
import { isAlive, maxAgeMs, touch } from './liveness.js'
import { createFailureStreak, escalationTicks } from '../workers/failure-streak.js'

function fileAgedMs(ageMs) {
  const path = join(mkdtempSync(join(tmpdir(), 'purger-alive-')), 'alive')
  writeFileSync(path, '')
  const at = (Date.now() - ageMs) / 1000
  utimesSync(path, at, at)
  return path
}

const streak = () => createFailureStreak({ label: '[purger] queue', escalateAfter: escalationTicks(60000) })

describe('purger liveness', () => {
  it('allows the stale-claim window plus one poll before it calls the purger dead', () => {
    const env = { PURGER_POLL_INTERVAL_MS: '60000' }
    expect(maxAgeMs(env)).toBe(15 * 60000 + 60000)
    expect(isAlive({ ...env, WORKER_LIVENESS_FILE: fileAgedMs(maxAgeMs(env) - 30000) }, Date.now())).toBe(true)
    expect(isAlive({ ...env, WORKER_LIVENESS_FILE: fileAgedMs(maxAgeMs(env) + 30000) }, Date.now())).toBe(false)
  })

  it('calls a purger dead whose liveness file was never written', () => {
    expect(isAlive({ WORKER_LIVENESS_FILE: join(tmpdir(), 'no-such-purger.alive') }, Date.now())).toBe(false)
  })

  it('refreshes the file on touch', () => {
    const env = { WORKER_LIVENESS_FILE: fileAgedMs(60 * 60000) }
    touch(env.WORKER_LIVENESS_FILE)
    expect(isAlive(env, Date.now())).toBe(true)
  })

  it('reports a finished tick and stays silent while a tick hangs', async () => {
    const alive = vi.fn()
    const tx = Object.assign(() => Promise.resolve([]), { unsafe: () => Promise.resolve([]) })
    await createPurger({ sql: /** @type {never} */ ({ begin: (cb) => cb(tx) }), deps: /** @type {never} */ ({}), streak: streak(), alive }).tick()
    expect(alive).toHaveBeenCalledTimes(1)

    const stuck = vi.fn()
    const purger = createPurger({
      sql: /** @type {never} */ ({ begin: () => new Promise(() => {}) }),
      deps: /** @type {never} */ ({}),
      streak: streak(),
      alive: stuck,
    })
    void purger.tick()
    await purger.tick()
    await new Promise((done) => setTimeout(done, 10))
    expect(stuck).not.toHaveBeenCalled()
  })
})
