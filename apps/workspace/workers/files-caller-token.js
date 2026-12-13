// @ts-check
const { SignJWT, importPKCS8 } = require('jose')
const { isTokenSafeDestination } = require('./token-safe-destination')

const AUDIENCE = 'files'
const SIGNING_KEY_ENV = 'FILES_SIGNING_KEY'
const ONE_CALL_SECONDS = 300
const LONGEST_SECONDS = 3 * 60 * 60

/** @typedef {'web' | 'agent' | 'maintenance'} FilesActor */
/** @typedef {{ token: string, expiresAt: number }} FilesCallerToken */

class FilesDeadlinePassed extends RangeError {
  /** @param {number} until */
  constructor(until) {
    super(`the run a file service token was asked for ended at ${until}`)
    this.name = 'FilesDeadlinePassed'
  }
}

class FilesDestinationUnsafe extends Error {
  constructor() {
    super('Withholding the file service credentials: FILES_URL is plain HTTP to a non-internal host')
    this.name = 'FilesDestinationUnsafe'
  }
}

/** @type {{ der: string, key: ReturnType<typeof importPKCS8> } | null} */
let imported = null

/** @param {NodeJS.ProcessEnv} env */
function signingKey(env) {
  const der = env[SIGNING_KEY_ENV]
  if (!der) return null
  if (imported?.der !== der) {
    imported = { der, key: importPKCS8(`-----BEGIN PRIVATE KEY-----\n${der}\n-----END PRIVATE KEY-----`, 'EdDSA') }
  }
  return imported.key
}

/**
 * @param {{ organizationId: string, actor: FilesActor, until?: number | null, env?: NodeJS.ProcessEnv, now?: number }} wanted
 * @returns {Promise<FilesCallerToken | null>}
 */
async function mintFilesToken({ organizationId, actor, until = null, env = process.env, now = Date.now() }) {
  const key = signingKey(env)
  if (!key) return null
  const issuedAt = Math.floor(now / 1000)
  if (until !== null && until <= issuedAt) throw new FilesDeadlinePassed(until)
  const asked = until === null ? issuedAt + ONE_CALL_SECONDS : Math.floor(until)
  const expiresAt = Math.min(asked, issuedAt + LONGEST_SECONDS)
  const token = await new SignJWT({ org: organizationId, actor })
    .setProtectedHeader({ alg: 'EdDSA' })
    .setAudience(AUDIENCE)
    .setIssuedAt(issuedAt)
    .setExpirationTime(expiresAt)
    .sign(await key)
  return { token, expiresAt }
}

/**
 * @param {{ organizationId: string, actor: FilesActor, filesUrl: string, retiringToken?: string, env?: NodeJS.ProcessEnv }} caller
 * @returns {Promise<Record<string, string>>}
 */
async function filesCallerHeaders({ organizationId, actor, filesUrl, retiringToken = '', env = process.env }) {
  const minted = await mintFilesToken({ organizationId, actor, env })
  /** @type {Record<string, string>} */
  const headers = retiringToken ? { 'x-internal-token': retiringToken, 'x-organization-id': organizationId } : {}
  if (minted) headers.authorization = `Bearer ${minted.token}`
  if (Object.keys(headers).length > 0 && !isTokenSafeDestination(filesUrl)) throw new FilesDestinationUnsafe()
  return headers
}

module.exports = {
  FILES_TOKEN_LONGEST_SECONDS: LONGEST_SECONDS,
  FilesDeadlinePassed,
  FilesDestinationUnsafe,
  filesCallerHeaders,
  mintFilesToken,
}
