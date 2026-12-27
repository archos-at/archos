// @ts-check
const { filesCallerHeaders } = require('../workers/files-caller-token')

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
 * @param {{ filesUrl: string, fetchImpl?: typeof fetch, env?: NodeJS.ProcessEnv }} options
 * @returns {(organizationId: string, home: string) => Promise<void>}
 */
function createForgetHome({ filesUrl, fetchImpl = fetch, env = process.env }) {
  return async function forgetHome(organizationId, home) {
    const headers = await filesCallerHeaders({ organizationId, actor: 'maintenance', filesUrl, env })
    if (!headers) throw new Error('FILES_SIGNING_KEY is not configured')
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
