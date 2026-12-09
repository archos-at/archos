// @ts-check
/**
 * The purger's liveness file, and the check its Kubernetes liveness probe runs
 * (`node purger/liveness.js`, deploy/pulumi/src/app/workers.ts).
 *
 * `tick()` skips while the previous tick still runs, so one await that never
 * settles stops the purger without a crash. The loop touches the file at start,
 * after each purged row and after each tick; the probe fails once it is older
 * than the stale-claim window plus one poll, the age at which the queue already
 * hands the row to another claimer.
 */
const { statSync, writeFileSync } = require('node:fs')
const { STALE_CLAIM_MINUTES } = require('./db')

const DEFAULT_FILE = '/tmp/purger.alive'
const DEFAULT_POLL_MS = 60000

/** @param {NodeJS.ProcessEnv} env */
function livenessFile(env) {
  return env.WORKER_LIVENESS_FILE || DEFAULT_FILE
}

/** @param {NodeJS.ProcessEnv} env */
function maxAgeMs(env) {
  const poll = parseInt(env.PURGER_POLL_INTERVAL_MS || String(DEFAULT_POLL_MS), 10)
  return STALE_CLAIM_MINUTES * 60000 + poll
}

/** @param {string} path */
function touch(path) {
  try {
    writeFileSync(path, new Date().toISOString())
  } catch (error) {
    console.error(`[purger] failed to write the liveness file ${path}:`, error)
  }
}

/**
 * @param {NodeJS.ProcessEnv} env
 * @param {number} now
 */
function isAlive(env, now) {
  try {
    return now - statSync(livenessFile(env)).mtimeMs < maxAgeMs(env)
  } catch {
    return false
  }
}

if (require.main === module) {
  process.exit(isAlive(process.env, Date.now()) ? 0 : 1)
}

module.exports = { isAlive, livenessFile, maxAgeMs, touch }
