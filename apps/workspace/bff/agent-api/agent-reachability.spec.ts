// @disk-inputs: app/api/**, bff/agent-api/catalog/**
/**
 * @vitest-environment node
 */

import { readdirSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { calleeName, nodesOf, parseSource, ts } from '@/test-utils/source-ast'
import { toJsonSchema } from '@/lib/api/zod-json-schema'
import { AGENT_OPERATIONS, DOOR_OPERATIONS, MERGED_OPERATIONS, variantOfRoute } from './catalog'
import { exposureOf, isOnDoor, isRouteOnPlatform, rowOfferedTo } from './exposure'
import { PROXY_ROUTES } from '@/lib/proxy/v1-allowlist'
import type { Exposure, WithheldCategory } from './exposure.config'
import { type AgentOperation, type Sensitivity, descriptionOf, isMerged, isShelfRoutes, pathParams, routesOf, servesOwnShelf } from './operation'

const HERE = dirname(fileURLToPath(import.meta.url))
const API_DIR = join(HERE, '../../app/api')
const CATALOG_DIR = join(HERE, 'catalog')

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const

type ExemptionCategory = WithheldCategory | 'other'

interface Exemption {
  readonly category: ExemptionCategory
  readonly reason: string
}

const NOT_AN_AGENT_CAPABILITY: Record<string, Exemption> = {
  'PUT /api/documents/[id]/drawings': {
    category: 'other',
    reason: 'the canvas saving a person’s own hand on a page; an agent draws beside it with drawing-change `act: draw`',
  },
  'GET /api/cad/connection': {
    category: 'other',
    reason: 'the person’s own machines, for their settings; an agent reads what is open on them through cad-read `view: status`',
  },
  'POST /api/cad/connection': {
    category: 'other',
    reason: 'makes the one-time code that connects a machine: a credential the person carries to it themselves',
  },
  'GET /api/cad/installer/[system]': {
    category: 'other',
    reason: 'a program the person downloads and starts on their own machine; an agent has no machine to install it on',
  },
  'POST /api/organization/file-servers': {
    category: 'other',
    reason: 'makes the one-time code or link that connects the office’s file server: a credential an administrator hands on themselves',
  },
  'POST /api/organization/file-servers/[serverId]/links': {
    category: 'ui-state',
    reason: 'the one press that links every matched folder; an agent links the same folders with folder-change `act: server-link`, many in one script-run',
  },
  'GET /api/file-server/installer/[system]': {
    category: 'other',
    reason: 'a program an administrator downloads and starts on the office’s file server; an agent has no machine to install it on',
  },
  'POST /api/projects/[id]/server-files/browse': {
    category: 'ui-state',
    reason: 'the person’s own look into the office’s server; an agent asks the same service with files-browse and a path under /server/',
  },
  'GET /api/projects/[id]/server-files/destination': {
    category: 'ui-state',
    reason: 'names the folder a copy will go into before the person presses the button; an agent reads `filedIn` in the answer of document-upload `as: server`, which picks the same folder',
  },
  'DELETE /api/projects/[id]/server-files/keep-runs/[runId]': {
    category: 'ui-state',
    reason: 'puts the line about an ended copy away on the person’s own page; the copies stay and nothing else reads the line. An agent stops a running copy with file-run-change `act: stop-server`',
  },
  'POST /api/projects/[id]/server-files/newer': {
    category: 'ui-state',
    reason: 'the mark on the documents of an open list whose file on the office’s server is newer; an agent sees the same on each row of files-browse there, and in document-get `view: status`',
  },
  'POST /api/documents/[id]/server-origin': {
    category: 'ui-state',
    reason: 'the details comparing a document with the office’s server by content while they are open. An agent gets less in one answer: document-get `view: status` says where the copy came from, a files-browse row there whether its file is newer or may differ; that it is gone, or lies elsewhere now, it finds by looking',
  },
  'DELETE /api/cad/devices/[deviceId]': {
    category: 'other',
    reason: 'cuts one of the person’s own machines off, in their settings; an agent ends any of the office’s through organization-change `act: computer-end`',
  },
  'GET /api/projects/[id]/cad/changes/[changeId]': {
    category: 'ui-state',
    reason: 'one change on its card; an agent reads the same through cad-read `view: change`',
  },
  'PUT /api/documents/[id]/page': {
    category: 'ui-state',
    reason: 'the whole text the page editor saves while a person types; an agent changes the same page by exact edits through wiki-edit',
  },
  'POST /api/documents/[id]/page/decision': {
    category: 'other',
    reason: 'a person takes back what an agent wrote in a page, or brings it back; the agent changes the page again with wiki-edit instead',
  },
  'PUT /api/documents/[id]/annotations/[annotationId]/viewpoint/snapshot': {
    category: 'ui-state',
    reason: 'the picture the model viewer renders in the person’s browser as they set a view on a mark; an agent sets no view in a browser, and a BCF file brings its pictures through model-marks-bcf-import',
  },
  'POST /api/feedback/images': {
    category: 'other',
    reason: 'the image bytes the feedback editor uploads on paste or drop into the office bucket; an agent writes a report or reply as Markdown text through feedback-report-submit and feedback-thread-reply',
  },
  'GET /api/feedback/team-images/[mediaId]': {
    category: 'other',
    reason: 'the bytes of an image the team put in a PostHog reply, for an <img> in the thread; feedback-thread-get names it by its path, and an agent reads no pixels through the API',
  },
  'GET /api/connectors/[id]/icon': {
    category: 'other',
    reason: 'the bytes of a connected service’s own picture, for an <img>; connector-overview-get names it by its path, and an agent reads no pixels through the API',
  },
  'GET /api/connectors/directory/icon': {
    category: 'other',
    reason: 'the bytes of a listed service’s public picture, for an <img>; connector-directory-search names it by its path, and an agent reads no pixels through the API',
  },
  'GET /api/feedback/images/[mediaId]': {
    category: 'other',
    reason: 'the image bytes an <img> in a feedback message loads; feedback-thread-get names each image by its path in the Markdown, and an agent reads no pixels through the API',
  },
  'POST /api/documents/zip': {
    category: 'other',
    reason: '„Als ZIP herunterladen“ packs files a person hands on into one archive for their browser to save; an agent reads each file through document-download and needs no archive',
  },
  'POST /api/documents/zip/download': {
    category: 'other',
    reason: 'the archive itself, streamed to the browser that asked through a form; an agent reads each file through document-download and needs no archive',
  },
  'GET /api/documents/copy-targets': {
    category: 'other',
    reason: 'the shelves the „Kopieren nach …“ picker offers a person; an agent names the shelf in the `target` of file-run-start `kind: copy`, finds projects through project-list, and the run checks the write itself',
  },
  'POST /api/proposals/apply-many': {
    category: 'other',
    reason: '„Alle übernehmen“ on one answer’s cards: it walks the proposals the person picked through applyProposal and adds no capability; an agent applies each with proposal-apply, which the person decides',
  },
  'GET /api/ris/document': {
    category: 'external-service',
    reason: 'the RIS text dialog proxies the public legal text service; an agent reads a RIS document by number or URL through law-lookup (`instrument`)',
  },
  '* /api/auth/callback': {
    category: 'other',
    reason: 'the AuthKit OAuth callback; it creates the browser session an agent does not have',
  },
  'GET /api/connectors/callback': {
    category: 'other',
    reason: 'where a connected service sends the person’s browser back after its consent page; an agent has no browser session to finish the sign-in with',
  },
  '* /api/auth/signin': {
    category: 'other',
    reason: 'the browser sign-in redirect; an agent signs in through MCP OAuth instead',
  },
  '* /api/auth/websocket-scope': {
    category: 'other',
    reason: 'mints WebSocket scope headers for the browser’s chat socket; transport, not an act',
  },
  '* /api/auth/connection-diagnostics': {
    category: 'other',
    reason: 'diagnoses the browser’s own connection to AuthKit; meaningless for an agent',
  },
  'GET /api/user/session': {
    category: 'other',
    reason: 'tells a signed-out browser tab whether the same person is back; an agent has no browser session',
  },
  '* /api/stream': {
    category: 'other',
    reason: 'the browser’s server-sent event stream; an agent reads state through operations instead',
  },
  '* /api/realtime': {
    category: 'other',
    reason: 'the browser’s live channel (presence, typing); transport, not an act',
  },
  '* /api/realtime/send': {
    category: 'ui-state',
    reason: 'the browser’s live channel (presence, typing); transport, not an act',
  },
  'GET /api/sites/search': {
    category: 'ui-state',
    reason: 'suggestions for one address field while the person types; an agent resolves a whole line through knowledge-get `view: site`',
  },
  'PUT /api/projects/[id]/intake/step': {
    category: 'ui-state',
    reason: 'records where a person’s browser left the setup sheet; an agent reads the intake through project-intake-get and has no sheet to resume',
  },
  '* /api/conversations/[id]/typing': {
    category: 'ui-state',
    reason: 'a typing indicator for the person at the keyboard; an agent has no keyboard',
  },
  '* /api/conversations/[id]/live': {
    category: 'other',
    reason: 'the browser’s server-sent event stream of a turn; an agent reads messages instead',
  },
  '* /api/conversations/[id]/frames': {
    category: 'other',
    reason: 'lets the browser resume its chat socket where it dropped; transport, not an act',
  },
  '* /api/conversations/[id]/messages/[messageId]/stopped': {
    category: 'ui-state',
    reason: 'cuts an answer to the text the Stop button had on screen; only the browser knows what it showed',
  },
  'GET /api/documents/[id]/view': {
    category: 'ui-state',
    reason: 'an uploaded HTML document rendered as a page, served only into the viewer’s sandboxed frame; an agent reads its bytes through document-file-get or hands on document-download',
  },
  'GET /api/conversations/[id]/draft/view': {
    category: 'ui-state',
    reason: 'an HTML draft rendered as a live page, served only into the chat’s sandboxed frame; an agent reads the draft through conversation-draft-get',
  },
  'POST /api/documents/[id]/review/visit': {
    category: 'ui-state',
    reason: 'marks when the person last opened the sheet, so the panel shows what came since; an agent reading it is no visit',
  },
  'GET /api/documents/[id]/snap-targets': {
    category: 'ui-state',
    reason: 'the linework a browser snaps a pointer to while placing a measurement; an agent measures through document-measure',
  },
  'POST /api/documents/by-id': {
    category: 'ui-state',
    reason: 'the citation peek resolves the document ids the sources on screen carry into listing rows in one batch; an agent reads a document by its id through document-get',
  },
  'POST /api/notifications/push/devices': {
    category: 'ui-state',
    reason: 'registers this browser’s Web Push subscription; an agent has no browser to notify',
  },
  '* /api/notifications/push/config': {
    category: 'other',
    reason: 'the VAPID public key a browser subscribes with; transport, not an act',
  },
  '* /api/mcp': {
    category: 'other',
    reason: 'the MCP endpoint itself: it is the door every operation here goes through',
  },
  'GET /api/platform/handovers': {
    category: 'other',
    reason: 'the switches the person sees in Platform → Agents; an agent calls the operation, and the door asks the person or, where they handed it over, does not',
  },
  'PUT /api/platform/handovers/[act]': {
    category: 'other',
    reason: 'which confirmations the person hands over to their agent: an agent that could widen this would confirm for itself',
  },
  '* /api/platform/mcp': {
    category: 'other',
    reason: 'the platform door (ADR-0126): the MCP endpoint for the operator console, through which the platform operations are called',
  },
  '* /api/a2a': {
    category: 'other',
    reason: 'the A2A endpoint (ADR-0124): another protocol onto the ask operations, which an MCP client calls directly',
  },
  '* /api/v1/[...path]': {
    category: 'other',
    reason: 'transport proxy to the backend; each path it forwards (PROXY_ROUTES) stands in PROXIED_BACKEND_PATHS with its own reason',
  },
  'POST /api/projects/[id]/decisions/suggestion': {
    category: 'model-compute',
    reason: 'a hint for the person typing a decision; an agent judges folder and contradiction itself, over what `nearTo` finds',
  },
  '* /api/dictation': {
    category: 'model-compute',
    reason: 'speech-to-text for the person’s microphone; an agent sends text',
  },
  'POST /api/base-knowledge/[entryId]/relist': {
    category: 'ui-state',
    reason: 'the „Rückgängig“ of the toast after „Nicht mehr als Norm führen“, seconds after the person took the norm off; an agent proposes the file again (base-knowledge-change `act: propose`) and the person confirms it',
  },
  'POST /api/organization/memory': {
    category: 'other',
    reason: 'the organization memory panel’s own add form; an agent keeps a note at every scope through memory-change `act: create`, whose route is /api/memory/notes',
  },
  'POST /api/projects/[id]/memory': {
    category: 'other',
    reason: 'the project memory panel’s own add form; an agent keeps a note at every scope through memory-change `act: create`, whose route is /api/memory/notes',
  },
  'POST /api/user/memory': {
    category: 'other',
    reason: 'the personal memory panel’s own add form; an agent keeps a note at every scope through memory-change `act: create`, whose route is /api/memory/notes',
  },
  '* /api/openapi': {
    category: 'other',
    reason: 'the machine-readable description of these operations; an agent reads it through describe-operation instead',
  },
}

const PROXIED_BACKEND_PATHS: Record<string, Exemption> = {
  'GET /api/v1/data_sources': {
    category: 'ui-state',
    reason: 'the sources the person’s chat composer offers to switch on for their next question, and whether it reads pictures; an agent switches no composer, and reads what those sources hold through workspace-search and law-lookup',
  },
}

const SENSITIVE: Record<string, Sensitivity> = {
  'PUT /api/projects/[id]/folders/[folderId]/access': 'access',
  'PUT /api/projects/[id]/server-folders': 'access',
  'DELETE /api/projects/[id]/server-folders': 'access',
  'DELETE /api/organization/file-servers/[serverId]': 'access',
  'DELETE /api/organization/file-servers/invitations/[invitationId]': 'access',
  'PATCH /api/sharing/[resourceType]/[resourceId]': 'access',
  'POST /api/sharing/[resourceType]/[resourceId]/grants': 'access',
  'PATCH /api/sharing/[resourceType]/[resourceId]/grants': 'access',
  'DELETE /api/sharing/[resourceType]/[resourceId]/grants/[subjectUserId]': 'access',
  'POST /api/organization/invitations': 'access',
  'POST /api/organization/invitations/[id]/resend': 'access',
  'DELETE /api/organization/invitations/[id]': 'access',
  'POST /api/connectors': 'access',
  'POST /api/organization/roles': 'access',
  'PATCH /api/organization/roles/[slug]': 'access',
  'DELETE /api/organization/roles/[slug]': 'access',
  'POST /api/projects/[id]/members': 'access',
  'DELETE /api/projects/[id]/members/[assignmentId]': 'access',
  'POST /api/documents/[id]/review/guests': 'access',
  'DELETE /api/documents/[id]/review/guests/[linkId]': 'access',
  'GET /api/organization/llm-credentials': 'secret',
  'POST /api/organization/llm-credentials': 'secret',
  'DELETE /api/organization/llm-credentials/[id]': 'secret',
  'POST /api/organization/llm-credentials/[id]/verify': 'secret',
  'PUT /api/organization/llm-credentials/mode': 'secret',
  'POST /api/organization/audit-portal': 'secret',
  'POST /api/platform/audit-portal': 'secret',
  'PUT /api/organization/model-config/zdr': 'control',
  'PUT /api/organization/upload-screening': 'control',
  'PUT /api/projects/[id]/upload-screening': 'control',
  'POST /api/documents/[id]/quarantine/release': 'control',
  'POST /api/quarantine/decisions': 'control',
  'POST /api/holds/[id]/release': 'control',
  'PUT /api/organization/download-log/retention': 'control',
  'PUT /api/organization/deleted-folder-content': 'control',
  'PUT /api/organization/confidential-release': 'control',
  'PUT /api/organization/model-sharing': 'control',
  'PUT /api/organization/connectors': 'control',
  'PUT /api/connectors/[id]/settings': 'control',
  'PUT /api/conversations/[id]/connectors': 'control',
  'PUT /api/organization/web-search': 'control',
  'POST /api/projects/[id]/mail-threads/[threadId]/follow': 'control',
}

const CONFIG_PATH_PREFIXES = [
  '/api/organization/settings',
  '/api/organization/instructions',
  '/api/organization/web-search',
  '/api/organization/model-config',
  '/api/organization/llm-credentials',
  '/api/organization/budgets',
  '/api/organization/usage',
  '/api/organization/upload-screening',
  '/api/projects/[id]/upload-screening',
  '/api/organization/deleted-folder-content',
  '/api/organization/confidential-release',
  '/api/organization/model-sharing',
  '/api/organization/connectors',
  '/api/organization/download-log/retention',
  '/api/organization/audit-portal',
  '/api/skills/curated',
  '/api/notifications/push',
  '/api/user/preferences',
  '/api/platform',
] as const

const underPrefix = (path: string, prefix: string): boolean => path === prefix || path.startsWith(`${prefix}/`)

interface RouteMethod {
  readonly key: string
  readonly path: string
  readonly method: string
  readonly file: string
}

function findRouteFiles(dir: string): string[] {
  const found: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) found.push(...findRouteFiles(path))
    else if (entry.name === 'route.ts') found.push(path)
  }
  return found
}

function apiPathOf(file: string): string {
  const dir = dirname(relative(API_DIR, file)).split('\\').join('/')
  return dir === '.' ? '/api' : `/api/${dir}`
}

interface Handler {
  readonly method: string
  readonly wrapper: string | undefined
}

const NOT_PERSON_FACING_WRAPPERS: readonly string[] = ['internalApiRoute', 'publicApiRoute', 'guestApiRoute']

const isMethod = (name: string): boolean => METHODS.some((method) => method === name)

function isExported(statement: ts.Statement): boolean {
  const modifiers = ts.canHaveModifiers(statement) ? ts.getModifiers(statement) : undefined
  return modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) ?? false
}

function wrapperOf(initializer: ts.Expression | undefined): string | undefined {
  if (initializer && ts.isCallExpression(initializer)) return calleeName(initializer)
  return initializer && ts.isIdentifier(initializer) ? initializer.text : undefined
}

function handlersIn(file: string): Handler[] {
  return parseSource(file).statements.flatMap((statement): Handler[] => {
    if (!isExported(statement)) return []
    if (ts.isFunctionDeclaration(statement) && statement.name && isMethod(statement.name.text)) {
      return [{ method: statement.name.text, wrapper: undefined }]
    }
    if (!ts.isVariableStatement(statement)) return []
    return statement.declarationList.declarations.flatMap((declaration): Handler[] =>
      ts.isIdentifier(declaration.name) && isMethod(declaration.name.text)
        ? [{ method: declaration.name.text, wrapper: wrapperOf(declaration.initializer) }]
        : [],
    )
  })
}

function personFacingRouteMethods(): RouteMethod[] {
  const found: RouteMethod[] = []
  for (const file of findRouteFiles(API_DIR)) {
    const path = apiPathOf(file)
    for (const { method, wrapper } of handlersIn(file)) {
      if (wrapper !== undefined && NOT_PERSON_FACING_WRAPPERS.includes(wrapper)) continue
      found.push({ key: `${method} ${path}`, path, method, file })
    }
  }
  return found.sort((a, b) => a.key.localeCompare(b.key))
}

function listedIn(map: Record<string, unknown>, route: RouteMethod): boolean {
  return route.key in map || `* ${route.path}` in map
}

function isExempt(route: RouteMethod): boolean {
  return listedIn(NOT_AN_AGENT_CAPABILITY, route)
}

const ROUTES = personFacingRouteMethods()
const COVERED = new Set(AGENT_OPERATIONS.map((op) => `${op.method} ${op.path}`))
const UNCOVERED = ROUTES.filter((route) => !COVERED.has(route.key) && !isExempt(route)).map((r) => r.key)

describe('every person-facing route is agent-reachable (ADR-0122)', () => {
  it('finds the routes', () => {
    expect(ROUTES.length).toBeGreaterThan(200)
  })

  it('every route has an operation or a stated exemption', () => {
    expect(
      UNCOVERED,
      'Add an operation to lib/agent-api/catalog/<domain>.ts, or a reason to NOT_AN_AGENT_CAPABILITY.',
    ).toEqual([])
  })

  it('a sensitive capability is catalogued with exactly its class, and nothing else carries one', () => {
    const catalogued = Object.fromEntries(
      AGENT_OPERATIONS.filter((op) => op.sensitivity).map((op) => [`${op.method} ${op.path}`, op.sensitivity]),
    )
    expect(catalogued).toEqual(SENSITIVE)
  })

  it('every exemption names a route that exists, with a reason', () => {
    const paths = new Set(ROUTES.map((route) => route.path))
    const keys = new Set(ROUTES.map((route) => route.key))
    for (const key of Object.keys(SENSITIVE)) expect(keys.has(key), `${key} matches no route`).toBe(true)
    for (const [key, { reason }] of Object.entries(NOT_AN_AGENT_CAPABILITY)) {
      expect(reason.length, key).toBeGreaterThan(30)
      const [method, path] = key.split(' ') as [string, string]
      if (path === '/api/mcp') continue
      expect(method === '*' ? paths.has(path) : keys.has(key), `${key} matches no route`).toBe(true)
    }
  })
})

describe('every UI action is a door value, or the person’s alone for every agent alike (ADR-0122, ADR-0225)', () => {
  const operationOf = new Map(AGENT_OPERATIONS.map((op) => [`${op.method} ${op.path}`, op]))
  const stated = (text: string | undefined): boolean => (text ?? '').length > 30
  const onTheDoor = (name: string, entry: Exposure): boolean =>
    rowOfferedTo('person', entry) ||
    rowOfferedTo('turn', entry) ||
    isRouteOnPlatform(name)
  const personsAlone = (entry: Exposure): boolean =>
    stated(entry.withheld?.reason) || (entry.office === false && entry.platform !== true && stated(entry.reason))

  it('reaches every route a person calls through the door, or says why it is the person’s alone', () => {
    const neither = ROUTES.filter((route) => !isExempt(route)).flatMap((route) => {
      const op = operationOf.get(route.key)
      const entry = op && exposureOf(op.name)
      if (!op || !entry) return [route.key]
      return onTheDoor(op.name, entry) || personsAlone(entry) ? [] : [`${route.key} (${op.name})`]
    })
    expect(
      neither,
      'Offer its operation (or the variant that runs it) in exposure.config.ts, or withhold it with a category and a reason, ' +
        'or take it off the office door (`office: false`) with the reason only a person decides it.',
    ).toEqual([])
  })

  it('refuses a route that is the person’s alone to every agent alike: no token and no turn is offered it', () => {
    for (const op of AGENT_OPERATIONS) {
      const entry = exposureOf(op.name) as Exposure
      if (!personsAlone(entry)) continue
      expect([rowOfferedTo('person', entry), rowOfferedTo('turn', entry)], op.name).toEqual([false, false])
    }
  })

  it('states every backend path the UI reaches through the /api/v1 proxy, with its reason', () => {
    const forwarded = PROXY_ROUTES.map((route) => `${route.method} /api/v1/${route.shape.join('/')}`).sort()
    expect(forwarded, 'Give the path its entry in PROXIED_BACKEND_PATHS, or a route and an operation of its own.').toEqual(
      Object.keys(PROXIED_BACKEND_PATHS).sort(),
    )
    for (const [key, { reason }] of Object.entries(PROXIED_BACKEND_PATHS)) expect(stated(reason), key).toBe(true)
  })
})

describe('every person-facing route method is exactly one variant of one agent operation (ADR-0223)', () => {
  const doorRoutes = new Set(DOOR_OPERATIONS.filter((op) => !isMerged(op)).map((op) => op.name))

  it('a catalog operation is either an operation of the door or one variant of one merged operation, never both', () => {
    for (const op of AGENT_OPERATIONS) {
      expect(doorRoutes.has(op.name) !== (variantOfRoute(op.name) !== undefined), op.name).toBe(true)
    }
  })

  it('a merged operation runs only catalog operations, each one route method', () => {
    const catalog = new Set(AGENT_OPERATIONS)
    for (const merged of MERGED_OPERATIONS) {
      for (const routes of Object.values(merged.variants)) {
        for (const route of routesOf(routes)) expect(catalog.has(route), `${merged.name}: ${route.name}`).toBe(true)
      }
    }
  })

  it('the shelves of a variant take one input and are judged alike', () => {
    const judged = (op: AgentOperation) => ({
      readOnly: op.readOnly ?? op.method === 'GET',
      destructive: op.destructive ?? op.method === 'DELETE',
      sensitivity: op.sensitivity,
      feature: op.feature,
      personDecides: op.personDecides,
      confirms: op.requiresPersonConfirmation !== undefined,
      body: op.body !== undefined,
    })
    for (const merged of MERGED_OPERATIONS) {
      for (const [value, routes] of Object.entries(merged.variants)) {
        if (!isShelfRoutes(routes)) continue
        const label = `${merged.name} ${value}`
        expect(routes.project.path.startsWith('/api/projects/[id]'), label).toBe(true)
        expect(Object.keys(routes.project.params?.shape ?? {}).filter((key) => key !== 'id').sort(), label).toEqual(
          Object.keys(routes.office.params?.shape ?? {}).sort(),
        )
        expect(judged(routes.office), label).toEqual(judged(routes.project))
        if (!routes.personal) continue
        expect(servesOwnShelf(routes.personal), label).toBe(true)
        expect(Object.keys(routes.personal.params?.shape ?? {}).sort(), label).toEqual(Object.keys(routes.office.params?.shape ?? {}).sort())
        expect(judged(routes.personal), label).toEqual(judged(routes.office))
      }
    }
  })
})

describe('what the door offers (ADR-0122, amendments of 2026-10-21)', () => {
  const entry = (name: string): Exposure => exposureOf(name) as Exposure
  const offered = AGENT_OPERATIONS.filter((op) => isOnDoor(op.name))

  it('withholds an operation only with a category and a reason of its own', () => {
    for (const op of AGENT_OPERATIONS) {
      const withheld = entry(op.name).withheld
      if (withheld) expect(withheld.reason.length, op.name).toBeGreaterThan(30)
    }
  })

  it('offers no product configuration or screen state on an office door without a stated reason', () => {
    const config = offered
      .filter((op) => CONFIG_PATH_PREFIXES.some((prefix) => underPrefix(op.path, prefix)))
      .filter((op) => !entry(op.name).reason)
      .map((op) => op.name)
    expect(
      config,
      'Withhold it in exposure.config.ts (`withheld: { category, reason }`), or give its entry the `reason` it is office work.',
    ).toEqual([])
  })

  it('keeps the operator console on its own door: every /api/platform operation is the platform domain, and only those', () => {
    for (const op of AGENT_OPERATIONS) {
      expect(op.domain === 'platform', op.name).toBe(underPrefix(op.path, '/api/platform'))
    }
    expect(AGENT_OPERATIONS.filter((op) => op.domain === 'platform' && isOnDoor(op.name, 'office')).map((op) => op.name)).toEqual([])
  })

  it('lets the in-product agent write directly only on an office door operation (ADR-0221)', () => {
    const named = AGENT_OPERATIONS.filter((op) => entry(op.name).agentWrites === 'direct')
    expect(named.length).toBeGreaterThan(0)
    for (const op of named) {
      expect(isOnDoor(op.name, 'office'), op.name).toBe(true)
      expect(op.domain, op.name).not.toBe('platform')
    }
  })

  it('never sends an agent to a withheld operation: no offered text names one', () => {
    const withheld = AGENT_OPERATIONS.filter((op) => entry(op.name).withheld).map((op) => op.name)
    const texts = [
      ...offered.map((op) => [op.name, [op.summary, op.description, ...[op.params, op.query, op.body].map((schema) => (schema ? JSON.stringify(toJsonSchema(schema)) : ''))].join(' ')] as const),
      ...MERGED_OPERATIONS.map((op) => [op.name, [op.summary, descriptionOf(op, Object.keys(op.variants)), ...Object.values(op.variants).map((routes) => routes.summary)].join(' ')] as const),
    ]
    for (const [name, text] of texts) {
      const named = withheld.filter((withheldName) => new RegExp(`(^|[^a-z-])${withheldName}($|[^a-z-])`).test(text))
      expect(named, name).toEqual([])
    }
  })
})

function propertyOf(object: ts.ObjectLiteralExpression, key: string): ts.Expression | undefined {
  for (const property of object.properties) {
    if (ts.isPropertyAssignment(property) && ts.isIdentifier(property.name) && property.name.text === key) return property.initializer
  }
  return undefined
}

function dynamicImportsIn(node: ts.Node): string[] {
  return nodesOf(node, ts.isCallExpression)
    .filter((call) => call.expression.kind === ts.SyntaxKind.ImportKeyword)
    .flatMap((call) => call.arguments.flatMap((argument) => (ts.isStringLiteralLike(argument) ? [argument.text] : [])))
}

function loadedRoutes(): Map<string, string[]> {
  const loads = new Map<string, string[]>()
  for (const file of readdirSync(CATALOG_DIR).filter((name) => name.endsWith('.ts') && !name.endsWith('.spec.ts'))) {
    for (const entry of nodesOf(parseSource(join(CATALOG_DIR, file)), ts.isObjectLiteralExpression)) {
      const name = propertyOf(entry, 'name')
      const load = propertyOf(entry, 'load')
      if (name && ts.isStringLiteralLike(name) && load) {
        loads.set(name.text, [...(loads.get(name.text) ?? []), ...dynamicImportsIn(load)])
      }
    }
  }
  return loads
}

describe('the catalog is well formed', () => {
  const routeKeys = new Set(ROUTES.map((route) => route.key))
  const loads = loadedRoutes()

  it('names are unique kebab-case <entity>-<verb>, at most 52 characters', () => {
    const holdsItsOwnName = (op: (typeof MERGED_OPERATIONS)[number]) => variantOfRoute(op.name)?.operation === op.name
    const names = [...AGENT_OPERATIONS, ...MERGED_OPERATIONS.filter((op) => !holdsItsOwnName(op))].map((op) => op.name)
    expect(new Set(names).size).toBe(names.length)
    for (const name of names) {
      expect(name, name).toMatch(/^[a-z][a-z0-9]*(-[a-z0-9]+)+$/)
      expect(name.length, name).toBeLessThanOrEqual(52)
    }
  })

  it('every operation names a route method that exists', () => {
    for (const op of AGENT_OPERATIONS) {
      expect(routeKeys.has(`${op.method} ${op.path}`), `${op.name}: ${op.method} ${op.path}`).toBe(true)
    }
  })

  it('two operations never share one route method', () => {
    const keys = AGENT_OPERATIONS.map((op) => `${op.method} ${op.path}`)
    const repeated = keys.filter((key, index) => keys.indexOf(key) !== index)
    expect(repeated).toEqual([])
  })

  it('load imports the route its path names', () => {
    for (const op of AGENT_OPERATIONS) {
      expect(loads.get(op.name) ?? [], op.name).toContain(`@/app${op.path}/route`)
    }
  })

  it('params match the path segments', () => {
    for (const op of AGENT_OPERATIONS) {
      const declared = Object.keys(op.params?.shape ?? {}).sort()
      expect(declared, op.name).toEqual([...pathParams(op.path)].sort())
    }
  })

  it('descriptions tell a model when to call it', () => {
    for (const op of AGENT_OPERATIONS) {
      expect(op.summary.length, op.name).toBeGreaterThan(8)
      expect(op.description.length, op.name).toBeGreaterThanOrEqual(40)
    }
  })

  it('every input schema exports to JSON Schema', () => {
    for (const op of AGENT_OPERATIONS) {
      for (const schema of [op.params, op.query, op.body]) {
        if (schema) expect(() => toJsonSchema(schema), op.name).not.toThrow()
      }
    }
  })
})
