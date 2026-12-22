// @ts-check
/**
 * The headers a chat turn's socket upgrade carries to the backend, from the
 * turn context the BFF resolved (`resolveTurnContext`, `./turn-context.ts`).
 *
 * Two callers, one copy. `server.js` proxies a browser's upgrade and sets these
 * on the forwarded request; the wake job (`lib/annotations/wake-job.ts`) opens
 * the socket itself, as the person whose act woke the agent (ADR-0106). Both
 * build the headers here, from the same data, so a field one of them forgets
 * cannot exist: before this, the mapping lived inline in `server.js` and the
 * wake would have been its second copy.
 *
 * The envelope builder below DUPLICATES `buildRequestContextEnvelopePayload`
 * in `request-context.ts`, which stays the one canonical definition: this file
 * is plain CommonJS because `server.js` requires it at startup with no build
 * step, and cannot import a TS module. `request-context.spec.ts` pins the two:
 * the field names and their order (the signature is over the bytes), and the
 * signed bytes for every fixture case. The production image copies this file
 * in by path (`deploy/Dockerfile`).
 */

// eslint-disable-next-line @typescript-eslint/no-require-imports
const crypto = require('crypto')

/**
 * The turn context as `GET /api/auth/websocket-scope` answers it. Every field
 * is the BFF's own, derived from the authenticated session; none is the
 * client's.
 *
 * @typedef {object} TurnContextData
 * @property {string | null | undefined} [header] base64url of the collection scope
 * @property {ReadonlyArray<string> | undefined} [scope]
 * @property {ReadonlyArray<unknown> | undefined} [scopedCollections]
 * @property {string | null | undefined} [organizationId]
 * @property {string | null | undefined} [userId]
 * @property {string | null | undefined} [accessToken]
 * @property {string | undefined} [projectId]
 * @property {string | undefined} [conversationId] the conversation the BFF AUTHORIZED, never a query param
 * @property {string | null | undefined} [projectContext]
 * @property {string | null | undefined} [projectMemory]
 * @property {string | null | undefined} [orgInstructions]
 * @property {boolean | undefined} [memoryReflectionEnabled]
 * @property {object | null | undefined} [modelOverrides]
 * @property {object | null | undefined} [budget]
 * @property {ReadonlyArray<string> | undefined} [disabledSources]
 * @property {string | null | undefined} [federalState]
 * @property {Requester | null | undefined} [requester] who `userId` is, by name (envelope-only)
 * @property {'run' | 'headless' | 'external' | undefined} [contextKind] the caller's kind; absent for a chat turn
 * @property {true | undefined} [typedByPerson] the person sent the turn from the app themselves
 */

/**
 * `RequestPerson` in `request-context.ts`.
 *
 * @typedef {object} Requester
 * @property {string | null | undefined} [name]
 * @property {string | null | undefined} [email]
 * @property {string | null | undefined} [organizationName]
 */

/**
 * `requesterOf` in `request-context.ts`: trimmed, empty as null, null when it names nobody.
 *
 * @param {Requester | null | undefined} value
 */
function requesterOf(value) {
  const requester = {
    name: value?.name?.trim() || null,
    email: value?.email?.trim() || null,
    organizationName: value?.organizationName?.trim() || null,
  }
  return requester.name || requester.email || requester.organizationName ? requester : null
}

/**
 * `RequestContextInput` in `request-context.ts`, as far as the envelope reads it.
 *
 * @typedef {object} EnvelopeInput
 * @property {string | null} [organizationId]
 * @property {string | null} [userId]
 * @property {string | null} [projectId]
 * @property {ReadonlyArray<unknown> | null} [collectionScope]
 * @property {string | null} [projectContext]
 * @property {string | null} [projectMemory]
 * @property {string | null} [orgInstructions]
 * @property {object | null} [modelOverrides]
 * @property {object | null} [budget]
 * @property {ReadonlyArray<string> | null} [disabledSources]
 * @property {boolean} [memoryReflectionEnabled]
 * @property {string | null} [federalState]
 * @property {string | null} [conversationId]
 * @property {number | null} [issuedAt]
 * @property {'bff'} [contextTransport]
 * @property {Requester | null} [requester]
 * @property {'run' | 'headless' | 'external' | null} [contextKind]
 * @property {true} [typedByPerson]
 */

/**
 * The signed `X-Request-Context` envelope (and its signature when
 * `secret` is set). Field list, omission rules and key order are those of
 * `buildRequestContextEnvelopePayload` in `request-context.ts`: every
 * field added since `memoryReflectionEnabled` was appended LAST so earlier
 * signed payloads stay byte-identical. `conversationId` and `issuedAt` make it
 * a credential (ADR-0054): which conversation asked, and when it was minted.
 *
 * Fail-open note (dev): with no secret the envelope is still minted and
 * forwarded, unsigned; the backend skips the signature check only when it has
 * no token configured either.
 *
 * @param {EnvelopeInput} input
 * @param {string | null | undefined} secret
 * @returns {Record<string, string>}
 */
function buildRequestContextEnvelopeHeaders(input, secret) {
  /** @type {Record<string, unknown>} */
  const payload = {}
  if (input.organizationId) payload.organizationId = input.organizationId
  if (input.userId) payload.userId = input.userId
  if (input.projectId) payload.projectId = input.projectId
  if (input.collectionScope && input.collectionScope.length > 0) payload.collectionScope = input.collectionScope
  if (input.contextTransport !== 'bff' && input.projectContext) payload.projectContext = input.projectContext
  if (input.contextTransport !== 'bff' && input.projectMemory) payload.projectMemory = input.projectMemory
  if (input.modelOverrides && Object.keys(input.modelOverrides).length > 0) {
    payload.modelOverrides = input.modelOverrides
  }
  if (input.budget) payload.budget = input.budget
  if (input.disabledSources && input.disabledSources.length > 0) payload.disabledSources = input.disabledSources
  if (input.memoryReflectionEnabled !== undefined) payload.memoryReflectionEnabled = input.memoryReflectionEnabled
  if (input.federalState) payload.federalState = input.federalState
  if (input.conversationId) payload.conversationId = input.conversationId
  if (input.issuedAt !== undefined && input.issuedAt !== null) payload.issuedAt = input.issuedAt
  if (input.contextTransport !== 'bff' && input.orgInstructions) payload.orgInstructions = input.orgInstructions
  if (input.contextTransport) payload.contextTransport = input.contextTransport
  const requester = requesterOf(input.requester)
  if (requester) payload.requester = requester
  if (input.contextKind) payload.contextKind = input.contextKind
  if (input.typedByPerson) payload.typedByPerson = true

  const json = JSON.stringify(payload)
  /** @type {Record<string, string>} */
  const headers = {
    'x-request-context': Buffer.from(json, 'utf8').toString('base64url'),
  }
  if (secret) {
    headers['x-request-context-sig'] = hmacHex(json, secret)
  }
  return headers
}

/**
 * The HMAC every signed internal header carries: SHA-256 over the raw JSON
 * with the internal token, hex. The request envelope and the turn decision
 * (`bff/conversation-context/wire.ts`) sign the same way.
 *
 * @param {string} json
 * @param {string} secret
 */
function hmacHex(json, secret) {
  return crypto.createHmac('sha256', secret).update(json, 'utf8').digest('hex')
}

/** @param {unknown} value */
const base64urlJson = (value) => Buffer.from(JSON.stringify(value), 'utf8').toString('base64url')

/**
 * Every header the upgrade carries for one turn context: the individual
 * service headers under their new names (`x-budget`, `x-organization-id`, ...,
 * the DUAL-WRITE the backend reads beside the envelope) and the signed
 * envelope, built from the SAME values.
 *
 * An authenticated context (organization and user) sends its prompt blocks by
 * the per-turn `POST /api/internal/turn-context` instead (`contextTransport:
 * 'bff'`), because base64 alone can push them past the upstream header-line
 * limit; an anonymous one keeps them inline.
 *
 * @param {TurnContextData} data
 * @param {{ issuedAt: number, secret: string | null | undefined }} options
 *   `issuedAt` is minted by the caller: the envelope's age is the age of THIS
 *   handshake, and a builder that stamped its own clock would refresh a payload
 *   a caller handed it.
 * @returns {Record<string, string>}
 */
function turnContextHeaders(data, { issuedAt, secret }) {
  /** @type {Record<string, string>} */
  const headers = {}
  const authenticated = Boolean(data.organizationId && data.userId)
  if (data.organizationId) {
    headers['x-organization-id'] = data.organizationId
    if (data.userId) headers['x-user-id'] = data.userId
  }
  if (data.accessToken) headers.authorization = `Bearer ${data.accessToken}`
  if (data.projectId) headers['x-project-id'] = data.projectId
  headers['x-feature-memory-reflection'] = data.memoryReflectionEnabled ? 'true' : 'false'
  if (data.modelOverrides) headers['x-model-overrides'] = base64urlJson(data.modelOverrides)
  if (data.budget) headers['x-budget'] = base64urlJson(data.budget)
  if (Array.isArray(data.disabledSources) && data.disabledSources.length > 0) {
    headers['x-disabled-sources'] = base64urlJson(data.disabledSources)
  }
  Object.assign(
    headers,
    buildRequestContextEnvelopeHeaders(
      {
        organizationId: data.organizationId,
        userId: data.userId,
        projectId: data.projectId,
        collectionScope: data.scopedCollections ?? data.scope,
        projectContext: data.projectContext,
        projectMemory: data.projectMemory,
        orgInstructions: data.orgInstructions,
        modelOverrides: data.modelOverrides,
        budget: data.budget,
        disabledSources: data.disabledSources,
        memoryReflectionEnabled: data.memoryReflectionEnabled,
        federalState: data.federalState,
        conversationId: data.conversationId,
        issuedAt,
        contextTransport: authenticated ? 'bff' : undefined,
        requester: data.requester,
        contextKind: data.contextKind,
        typedByPerson: data.typedByPerson,
      },
      secret,
    ),
  )
  return headers
}

/**
 * The headers of a chat-socket turn: the turn context without its collection
 * scope, which the turn takes from its signed decision (ADR-0194).
 *
 * @param {TurnContextData} data
 * @param {{ issuedAt: number, secret: string | null | undefined }} options
 * @returns {Record<string, string>}
 */
function socketTurnHeaders(data, options) {
  return turnContextHeaders({ ...data, header: undefined, scope: undefined, scopedCollections: undefined }, options)
}

module.exports = { buildRequestContextEnvelopeHeaders, hmacHex, socketTurnHeaders, turnContextHeaders }
