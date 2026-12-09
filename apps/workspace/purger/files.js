// @ts-check
const { mintFilesToken } = require('../workers/files-caller-token')

const UNFIT = /[^A-Za-z0-9_.:-]/g

const FORGET_TIMEOUT_MS = 5 * 60_000

/**
 * @param {'project' | 'chat'} kind
 * @param {string} id
 * @returns {string}
 */
function homeNamed(kind, id) {
  return `${kind}.${id.replace(UNFIT, '_')}`.slice(0, 200)
}

/**
 * @param {{ filesUrl: string, filesToken: string, fetchImpl?: typeof fetch, env?: NodeJS.ProcessEnv }} options
 * @returns {(organizationId: string, home: string) => Promise<void>}
 */
function createForgetHome({ filesUrl, filesToken, fetchImpl = fetch, env = process.env }) {
  return async function forgetHome(organizationId, home) {
    const minted = await mintFilesToken({ organizationId, actor: 'maintenance', env })
    /** @type {Record<string, string>} */
    const headers = filesToken ? { 'x-internal-token': filesToken, 'x-organization-id': organizationId } : {}
    if (minted) headers.authorization = `Bearer ${minted.token}`
    const res = await fetchImpl(`${filesUrl}/v1/homes/${encodeURIComponent(home)}`, {
      method: 'DELETE',
      headers,
      signal: AbortSignal.timeout(FORGET_TIMEOUT_MS),
    })
    if (!res.ok) {
      throw new Error(`the file service answered ${res.status} when asked to forget ${home}`)
    }
  }
}

module.exports = { createForgetHome, homeNamed }
