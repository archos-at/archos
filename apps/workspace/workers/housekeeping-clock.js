// @ts-check
/**
 * The backend's housekeeping clock, for Docker Compose (ADR-0082 step A1).
 *
 * The backend runs no housekeeping loop of its own: each cycle is an internal
 * route (`POST /v1/maintenance/housekeeping/<route>`), and something outside the
 * process has to call it. On Kubernetes that is one CronJob per route
 * (`deploy/pulumi/src/app/workers.ts`); Compose has no CronJobs, so this process
 * calls the same routes on the same cadences. The backend, the CronJobs and this
 * clock each have a test holding them to `contracts/housekeeping-routes.json`.
 *
 * A transient failure is a WARN, a streak of them escalates once
 * (`failure-streak.js`), and anything else is an ERROR.
 */

const {
  createFailureStreak,
  describeFailedResponse,
  describeTransportError,
  escalationTicks,
  isTransientStatus,
} = require('./failure-streak')

const LOG = '[housekeeping]'
const INTERNAL_TOKEN_HEADER = 'x-internal-token'

/**
 * Every route and its period. The same cadences as the Kubernetes CronJobs. `base-corpus` queues the
 * ingest jobs the corpus needs and records the ones that finished; the ingest workers run them.
 */
const ROUTES = [
  { route: 'ghost-jobs', everyMs: 2 * 60 * 1000, timeoutMs: 90 * 1000 },
  { route: 'job-events', everyMs: 60 * 60 * 1000, timeoutMs: 15 * 60 * 1000 },
  { route: 'chat-checkpoints', everyMs: 60 * 60 * 1000, timeoutMs: 15 * 60 * 1000 },
  { route: 'base-corpus', everyMs: 10 * 60 * 1000, timeoutMs: 10 * 60 * 1000 },
]

/**
 * A POST that waits as long as its signal says. `fetch` gives up on the answer's headers after
 * 300 s, below the longest budgets above.
 *
 * @typedef {(url: string, options: { method: string, headers: Record<string, string>,
 *   signal: AbortSignal }) => Promise<Response>} Post
 * @type {Post}
 */
function patientPost(url, options) {
  /** @type {typeof import('node:http')} */
  const { request } = require(url.startsWith('https:') ? 'node:https' : 'node:http')
  return new Promise((resolve, reject) => {
    request(url, options, (answer) => {
      /** @type {Buffer[]} */
      const chunks = []
      answer.on('data', (chunk) => chunks.push(chunk))
      answer.on('error', reject)
      answer.on('end', () => {
        const body = chunks.length > 0 ? Buffer.concat(chunks) : null
        resolve(new Response(body, { status: answer.statusCode }))
      })
    })
      .on('error', reject)
      .end()
  })
}

/**
 * One cycle of one route. Returns the route's JSON answer, or null when it failed.
 *
 * @param {{ backendUrl: string, internalToken: string }} config
 * @param {Post} fetchImpl
 * @param {{ failed(f: { kind: string, detail: string }): void, succeeded(): void }} streak
 * @param {{ route: string, timeoutMs: number }} job
 * @param {Pick<Console, 'log' | 'error'>} [log]
 */
async function runOnce(config, fetchImpl, streak, { route, timeoutMs }, log = console) {
  try {
    const res = await fetchImpl(`${config.backendUrl}/v1/maintenance/housekeeping/${route}`, {
      method: 'POST',
      headers: { [INTERNAL_TOKEN_HEADER]: config.internalToken },
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (!res.ok) {
      const failure = await describeFailedResponse(res)
      if (isTransientStatus(res.status)) streak.failed(failure)
      else log.error(`${LOG} ${route} failed: ${failure.detail}`)
      return null
    }
    streak.succeeded()
    const body = await res.json()
    log.log(`${LOG} ${route} ${JSON.stringify(body)}`)
    return body
  } catch (error) {
    streak.failed(describeTransportError(error))
    return null
  }
}

/**
 * Run every route now, then each on its own period, one cycle at a time per route.
 *
 * @param {{ backendUrl: string, internalToken: string }} config
 * @param {Post} [fetchImpl]
 */
function start(config, fetchImpl = patientPost) {
  for (const job of ROUTES) {
    const streak = createFailureStreak({ label: `${LOG} ${job.route}`, escalateAfter: escalationTicks(job.everyMs) })
    const tick = async () => {
      await runOnce(config, fetchImpl, streak, job)
      setTimeout(() => void tick(), job.everyMs)
    }
    void tick()
  }
}

/** @returns {{ backendUrl: string, internalToken: string }} */
function configFromEnv(env = process.env) {
  const backendUrl = (env.BACKEND_URL ?? '').replace(/\/+$/, '')
  const internalToken = env.INTERNAL_API_TOKEN ?? ''
  if (!backendUrl || !internalToken) {
    throw new Error(`${LOG} BACKEND_URL and INTERNAL_API_TOKEN are required`)
  }
  return { backendUrl, internalToken }
}

if (require.main === module) {
  start(configFromEnv())
}

module.exports = { ROUTES, configFromEnv, patientPost, runOnce, start }
