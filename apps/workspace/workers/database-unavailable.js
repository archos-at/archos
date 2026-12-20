// @ts-check
/**
 * Is this failure the database being unreachable, rather than a query being
 * wrong? The ONE definition, for every process that talks to Postgres.
 *
 * Three readers ask this question, in three module systems:
 *
 *   - the BFF (`bff/db/errors.ts`, TypeScript, bundled by Next), which
 *     answers an outage with one fixed ERROR line and a 503;
 *   - the log bridge (`observability/otel-logs.js`), which builds the regex
 *     that recognises the same outage in Next's own `⨯ Error: Failed query`
 *     records from {@link UNAVAILABLE_CODE_PATTERN};
 *   - the background workers (`scheduler/`, `purger/`), plain `node` processes
 *     with no build step, which log an outage as a warning until it persists
 *     (`./failure-streak.js`).
 *
 * It is CommonJS so all three can load it, and it lives in `workers/` because
 * that directory is copied into the runtime image whole (`deploy/Dockerfile`),
 * so a worker's `require` of it cannot go missing the way a single-file COPY
 * can. It used to be three copies, and they had already drifted: the log
 * bridge's regex lacked `EPIPE`. `database-unavailable.spec.mjs` fails when a
 * code is spelled anywhere else.
 */

/** SQLSTATEs that mean "no session", not "bad statement": class 08, and the three shutdown codes. */
const UNAVAILABLE_SQLSTATE_PATTERN = '08[0-9A-Z]{3}|57P0[123]'

/** Socket-level errnos a connect or a live connection fails with. */
const UNAVAILABLE_ERRNOS = Object.freeze([
  'ECONNREFUSED',
  'ECONNRESET',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EPIPE',
])

/** postgres.js's own connection codes (`Errors.connection` in the driver). */
const UNAVAILABLE_DRIVER_CODES = Object.freeze([
  'CONNECTION_CLOSED',
  'CONNECTION_ENDED',
  'CONNECTION_DESTROYED',
  'CONNECT_TIMEOUT',
])

/**
 * Every unavailable code as one regex alternation, unanchored and ungrouped,
 * for a caller matching printed output (`code: '<code>'` in Node's inspect).
 */
const UNAVAILABLE_CODE_PATTERN = [
  UNAVAILABLE_SQLSTATE_PATTERN,
  ...UNAVAILABLE_ERRNOS,
  ...UNAVAILABLE_DRIVER_CODES,
].join('|')

const UNAVAILABLE_CODE = new RegExp(`^(${UNAVAILABLE_CODE_PATTERN})$`)

const DATABASE_ONLY_CODE = new RegExp(`^(${[UNAVAILABLE_SQLSTATE_PATTERN, ...UNAVAILABLE_DRIVER_CODES].join('|')})$`)

const DATABASE_ERROR_NAMES = new Set(['PostgresError', 'TransactionFailed'])

const DRIZZLE_QUERY_PREFIX = 'Failed query: '

/** How deep `cause` is followed; Drizzle → driver → socket is three. */
const MAX_CAUSE_DEPTH = 5

/**
 * The first string `code` on the error or its causes that `accept` takes, or
 * undefined.
 *
 * @param {unknown} error
 * @param {(code: string) => boolean} accept
 * @returns {string | undefined}
 */
function findCauseCode(error, accept) {
  let current = error
  for (let depth = 0; depth < MAX_CAUSE_DEPTH && current; depth += 1) {
    if (typeof current === 'object' && current !== null && 'code' in current) {
      const code = /** @type {{ code: unknown }} */ (current).code
      if (typeof code === 'string' && accept(code)) return code
    }
    current = current instanceof Error ? current.cause : undefined
  }
  return undefined
}

/**
 * @param {string} code
 * @returns {boolean}
 */
function isDatabaseUnavailableCode(code) {
  return UNAVAILABLE_CODE.test(code)
}

class TransactionFailed extends Error {
  /**
   * @param {boolean} began
   * @param {unknown} cause
   */
  constructor(began, cause) {
    const reason = cause instanceof Error ? cause.message : String(cause)
    super(began ? `A transaction failed outside its body: ${reason}` : `Failed to begin a transaction: ${reason}`, { cause })
    this.name = 'TransactionFailed'
  }
}

/**
 * @param {unknown} error
 * @returns {boolean}
 */
function isDatabaseError(error) {
  if (!(error instanceof Error)) return false
  if (DATABASE_ERROR_NAMES.has(error.name) || error.message.startsWith(DRIZZLE_QUERY_PREFIX)) return true
  return Object.hasOwn(error, 'query') && (Object.hasOwn(error, 'parameters') || Object.hasOwn(error, 'params'))
}

/**
 * @param {unknown} error
 * @returns {string | undefined}
 */
function ownCode(error) {
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined
  return typeof error.code === 'string' ? error.code : undefined
}

/**
 * The first `code` on the error or its causes that says the database is
 * unreachable, or undefined.
 *
 * @param {unknown} error
 * @returns {string | undefined}
 */
function databaseUnavailableCode(error) {
  let fromDatabase = false
  let current = error
  for (let depth = 0; depth < MAX_CAUSE_DEPTH && current; depth += 1) {
    fromDatabase ||= isDatabaseError(current)
    const code = ownCode(current)
    if (code && (DATABASE_ONLY_CODE.test(code) || (fromDatabase && UNAVAILABLE_ERRNOS.includes(code)))) return code
    current = current instanceof Error ? current.cause : undefined
  }
  return undefined
}

/**
 * @template {{ begin: Function }} Sql
 * @param {Sql} sql
 * @returns {Sql}
 */
function namingTransactionFailures(sql) {
  return new Proxy(sql, {
    get(target, property, receiver) {
      if (property !== 'begin') return Reflect.get(target, property, receiver)
      return async (/** @type {unknown[]} */ ...args) => {
        const body = /** @type {(tx: unknown) => unknown} */ (args[args.length - 1])
        let began = false
        /** @type {{ error: unknown } | undefined} */
        let thrownByBody
        try {
          return await target.begin(...args.slice(0, -1), async (/** @type {unknown} */ tx) => {
            began = true
            try {
              const result = body(tx)
              return await (Array.isArray(result) ? Promise.all(result) : result)
            } catch (error) {
              thrownByBody = { error }
              throw error
            }
          })
        } catch (error) {
          if (thrownByBody?.error === error || isDatabaseError(error)) throw error
          throw new TransactionFailed(began, error)
        }
      }
    },
  })
}

module.exports = {
  MAX_CAUSE_DEPTH,
  TransactionFailed,
  UNAVAILABLE_CODE_PATTERN,
  UNAVAILABLE_DRIVER_CODES,
  UNAVAILABLE_ERRNOS,
  databaseUnavailableCode,
  findCauseCode,
  isDatabaseUnavailableCode,
  namingTransactionFailures,
}
