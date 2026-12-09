// @ts-check
const { SignJWT, importPKCS8 } = require('jose')

const AUDIENCE = 'files'
const SIGNING_KEY_ENV = 'FILES_SIGNING_KEY'
const ONE_CALL_SECONDS = 300
const LONGEST_SECONDS = 3 * 60 * 60

/** @typedef {'web' | 'agent' | 'maintenance'} FilesActor */
/** @typedef {{ token: string, expiresAt: number }} FilesCallerToken */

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
  const asked = until !== null && until > issuedAt ? Math.floor(until) : issuedAt + ONE_CALL_SECONDS
  const expiresAt = Math.min(asked, issuedAt + LONGEST_SECONDS)
  const token = await new SignJWT({ org: organizationId, actor })
    .setProtectedHeader({ alg: 'EdDSA' })
    .setAudience(AUDIENCE)
    .setIssuedAt(issuedAt)
    .setExpirationTime(expiresAt)
    .sign(await key)
  return { token, expiresAt }
}

module.exports = { FILES_TOKEN_LONGEST_SECONDS: LONGEST_SECONDS, mintFilesToken }
