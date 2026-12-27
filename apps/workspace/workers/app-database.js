// @ts-check
/**
 * The postgres-js client of the purger and of the maintenance sweeps
 * (`bff/scheduling/sweeps.ts`): one per process, connecting as `app_rw` like the
 * BFF. Their work spans tenants, so every transaction steps up to the platform
 * role explicitly (`./platform-scope.js`) rather than this connection being
 * privileged (ADR-0041).
 *
 * CommonJS because the purger is a plain `node` process with no build step.
 */

const postgres = require('postgres').default
const { namingTransactionFailures } = require('./database-unavailable')
const { bindingJavaScriptValues } = require('./driver-values')

/**
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {import('postgres').Sql}
 */
function createSql(env = process.env) {
  const url = env.APP_DATABASE_URL
  if (!url) throw new Error('APP_DATABASE_URL is not defined')
  return bindingJavaScriptValues(namingTransactionFailures(postgres(url, { prepare: false })))
}

module.exports = { createSql }
