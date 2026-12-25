// @ts-check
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

/** @type {{ der: string, key: Promise<import('jose').CryptoKey> } | null} */
let imported = null

/** @param {NodeJS.ProcessEnv} env */
function signingKey(env) {
  const der = env[SIGNING_KEY_ENV]
  if (!der) return null
  if (imported?.der !== der) {
    const pem = `-----BEGIN PRIVATE KEY-----\n${der}\n-----END PRIVATE KEY-----`
    imported = { der, key: import('jose').then(({ importPKCS8 }) => importPKCS8(pem, 'EdDSA')) }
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
  const { SignJWT } = await import('jose')
  const token = await new SignJWT({ org: organizationId, actor })
    .setProtectedHeader({ alg: 'EdDSA' })
    .setAudience(AUDIENCE)
    .setIssuedAt(issuedAt)
    .setExpirationTime(expiresAt)
    .sign(await key)
  return { token, expiresAt }
}

/**
 * @param {{ organizationId: string, actor: FilesActor, filesUrl: string, env?: NodeJS.ProcessEnv }} caller
 * @returns {Promise<{ authorization: string } | null>}
 */
async function filesCallerHeaders({ organizationId, actor, filesUrl, env = process.env }) {
  const minted = await mintFilesToken({ organizationId, actor, env })
  if (!minted) return null
  if (!isTokenSafeDestination(filesUrl)) throw new FilesDestinationUnsafe()
  return { authorization: `Bearer ${minted.token}` }
}

module.exports = {
  FILES_TOKEN_LONGEST_SECONDS: LONGEST_SECONDS,
  FilesDeadlinePassed,
  FilesDestinationUnsafe,
  filesCallerHeaders,
  mintFilesToken,
}
