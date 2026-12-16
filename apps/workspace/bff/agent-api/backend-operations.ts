import 'server-only'

import type { AuthorizedSession } from '@/lib/auth/types'
import { ApiError } from '@/lib/api/errors'
import { CHAT_PERMISSIONS } from '@/lib/authz/chat'
import { requireProjectAccess } from '@/lib/authz/projects'
import { withTenant } from '@/lib/db/tenant-context'
import { getBackendUrl } from '@/lib/backend-url'
import { InternalServiceUnavailableError, internalServiceHeaders } from '@/lib/internal-auth'
import { signedEnvelopeHeaders } from '@/lib/turns/signed-envelope'
import type { ContextKind } from '@/lib/conversation-context/types'
import { TurnBudgetExhaustedError } from '@/lib/turns/turn-context'
import backendTools from '../../tests/fixtures/backend-tools.schema.json'
import type { AgentDomain, ToolAnnotations } from './operation'
import { type OperationResult, readResponseBody } from './dispatch'
import { DEFAULT_EXCERPTS, HIT_TEXT_BUDGET, MAX_EXCERPTS, excerptsOf, fittedHits, withOperationNames, withRankedOrderNote, type ToolNames } from './door-text'
import { PRODUCT_NAME } from '@/lib/brand'
import { FEATURE_FLAGS, type KnownFeatureFlag } from '@/lib/authz/feature-flags'
import { TURN_DECISION_HEADER, TURN_DECISION_SIGNATURE_HEADER } from '@/lib/conversation-context/wire'
import { REQUEST_CONTEXT_HEADER_NAMES } from '@/lib/request-context'
import { knowledgeContextForTurn } from '@/lib/base-knowledge/context/service'
import type { ContextEdition, KnowledgeContext } from '@/lib/base-knowledge/context/wire'
import type { SignedTurn } from './principal'

export type { OperationResult }

export interface JsonSchemaObject {
  readonly type: 'object'
  readonly properties?: Record<string, unknown>
  readonly required?: readonly string[]
  readonly [keyword: string]: unknown
}

export type BackendAnnotations = Omit<ToolAnnotations, 'openWorldHint'> & { readonly openWorldHint: boolean }

export interface BackendOperation {
  readonly name: string
  readonly domain: Extract<AgentDomain, 'knowledge' | 'bim' | 'documents'>
  readonly summary: string
  readonly description: string
  readonly tool: string
  readonly inputSchema: JsonSchemaObject
  readonly annotations: BackendAnnotations
  readonly needsProject: boolean
  readonly projectOptionalForBase?: true
  readonly feature?: KnownFeatureFlag
  readonly statedKinds?: readonly string[]
  readonly carriesEditions?: true
  readonly doorArguments?: readonly string[]
  readonly readsKnowledgeContext?: true
  readonly answersWithSources?: true
}

interface FixtureTool {
  readonly name: string
  readonly description: string
  readonly inputSchema: JsonSchemaObject
  readonly annotations: Omit<ToolAnnotations, 'title'>
}

interface Entry {
  readonly name: string
  readonly tool: string
  readonly domain: BackendOperation['domain']
  readonly summary: string
  readonly description: string
  readonly needsProject: boolean
  readonly projectOptionalForBase?: true
  readonly openWorld?: boolean
  readonly feature?: KnownFeatureFlag
  readonly statedKinds?: readonly string[]
  readonly chatOnlyArguments?: readonly string[]
  readonly carriesEditions?: true
  readonly doorArguments?: Readonly<Record<string, unknown>>
  readonly readsKnowledgeContext?: true
  readonly answersWithSources?: true
}

const ENTRIES = [
  {
    name: 'knowledge-search',
    tool: 'knowledge_search',
    domain: 'knowledge',
    summary:
      'Search the project’s, the office’s and the building-law documents for quotable passages',
    description:
      'Search the stored documents for quotable passages: the shared OIB corpus (the Austrian building guidelines), ' +
      'the project’s documents and the office shelf. The evidence tool: each hit is an excerpt with a citation key to quote verbatim. ' +
      'Call it for any question that needs a passage from a stored document. Rewrite the question into a search query (topic, ' +
      'jurisdiction, year); the documents are mostly German, so query in the documents’ language. Narrow with `file_name` (an ' +
      'exact name from files-list), `doc_class` (a document type key such as `oib_guideline`), `title_contains` or `folder` (a ' +
      'folder path; it covers everything below it). `match: "exact"` finds every passage that contains the query literally, ' +
      'plus each matching file with its count and pages; use it for a number, a code, a name or to prove a term appears nowhere, ' +
      'with several spellings separated by `|`; `stemmed: true` also finds the inflected forms of each word (German stemming). ' +
      '`match: "regex"` is the same search with a pattern in Python syntax (case-insensitive, ' +
      '`|` is alternation; for example `MA 37/\\d{6}`); it needs one literal whole word or number it must contain (`MA ?37` has ' +
      'none), or a `folder`, `file_name` or `doc_class` to read in, and a pattern that backtracks is refused. A regex answer also ' +
      'lists every distinct matched string with its count, files and pages. `shelf` (`project`, `office` or `base`) reads one shelf ' +
      'only (`base` needs no `projectId`); a value outside the enum is refused; omitted, every shelf is read, the OIB corpus included, so pass `project` for whether something is in the ' +
      'project’s own documents; an exact or regex answer states per shelf how many documents were searched and how many matched. `context` (0 to 3, exact and regex only) adds the lines around every hit as an index. ' +
      '`document_type` (a type key such as `fire_safety_concept`) and `refers_to` (a norm, a law, a plan number or a kind of ' +
      'document) narrow to the documents ' + PRODUCT_NAME + ' read to be that kind or to refer to that, inside the search. ' +
      'A search that stops at its limit says its counts are lower bounds. `group_by: "document"` (ranked search only) returns one ' +
      'entry per document, its best passage and how many passages of the ranked pool it held, for which documents deal with a topic. ' +
      'A query that names only a guideline (`OIB 2`) returns every part of it with its ' +
      'scope and outline. ' +
      'Returns the platform’s configured number of hits (16 unless raised, at most 50; the header counts them), each with source, citation key, document type, folder and page. ' +
      `In a ranked search the first ${DEFAULT_EXCERPTS} carry their passage and the rest their header only; \`excerpts\` sets how many carry it. ` +
      'A `Folder:` line after them is a folder whose summary matches: a pointer to look inside with files-list or `folder`, never a source. ' +
      'A hit marked as a document ' + PRODUCT_NAME + ' wrote is knowledge the office approved, never a source for a normative value. When you know ' +
      'which document holds the answer, call passage-read instead; for the law itself call law-lookup. Never invent a ' +
      'citation or a file name; an empty result says how to retry.',
    needsProject: true,
    projectOptionalForBase: true,
    carriesEditions: true,
    doorArguments: {
      excerpts: {
        type: 'integer',
        minimum: 0,
        maximum: MAX_EXCERPTS,
        description:
          `Ranked search only: how many of the ranked hits carry their passage text, from the top (default ${DEFAULT_EXCERPTS}). ` +
          'The others show their header: source, page, clause and Citation. Raise it to read more passages in one answer.',
      },
    },
  },
  {
    name: 'passage-read',
    tool: 'read_passage',
    domain: 'knowledge',
    summary: 'Read the exact text of one passage, page or outline of a named document, such as a building-law clause',
    description:
      'Open a document you can already name. `document` alone returns its outline: the opening passage and a list of its ' +
      'top-level clauses with their pages. `document` with `clause` (a clause number such as `3.5.2`, a table caption, or the ' +
      'clause label a hit printed) or with `page` returns exactly that passage. `pages` (a range such as `4-6`, at most 30 pages) ' +
      'returns those pages in reading order without the overlap between neighbouring chunks, up to about 6k tokens; a read that ' +
      'stopped early ends with a `cursor`, which you pass back with the same `document` to continue. With the page count from ' +
      'files-list, request every range you need in one round. A deterministic lookup, not a search. Pass ' +
      '`document` exactly as files-list or a previous hit printed it (a file name or a display title). Call it when you know which ' +
      'document and want to know what it covers, or when a hit or a cross-reference points at a clause you have not read. ' +
      'Returns passages in document order, each with its ' +
      'source, citation key (quote it verbatim), document type, clause and page; an outline is an index, not evidence. An unknown ' +
      'name is refused with up to three close names to pass back exactly. When you do not know which document holds the answer, ' +
      'call knowledge-search.',
    needsProject: true,
  },
  {
    name: 'files-list',
    tool: 'list_files',
    domain: 'knowledge',
    summary: 'Browse the project’s and the office’s files by folder, name, type and date',
    description:
      'Browse the person’s own files as the Files pane shows them: which files exist, in which folder, of which document type, ' +
      'uploaded when. A deterministic, paged listing. Call it when the question is which files there are, not what they say, and ' +
      'first when you need an exact file name for passage-read or knowledge-search. No arguments: every file on the project, the ' +
      'office shelf and the conversation’s own files, by folder, after an overview of the top-level folders. Narrow with `folder`, ' +
      '`name_contains` (words that must all appear in the name or title), `doc_class`, `added_since` (YYYY-MM-DD), `sort: newest`, ' +
      '`topic`, or `shelf` (project, office_shelf, session, or base for the shared OIB corpus); page with `offset`. ' +
      '`view: tree` (with `depth` 1 to 4, default 2) returns a card per folder instead of file lines: counts, document-type mix, pages, ' +
      'dates and the current revision, under one heading per shelf when several are listed; use it for what is in a project or ' +
      'folder and which revision is current. ' +
      '`revisions_of` (a file name) lists that document’s revisions, newest first, with index or date, upload date and what ' +
      'changed; add `compare_to` (another revision’s or other file’s name, or `previous`) for what changed page by page, tables row by row. Returns one line per ' +
      'file: exact name, title, its shelf when several are listed, folder, document type, topics, revision mark, upload date and a one-line summary. An index, not a ' +
      'source: never cite it or answer what a file says from its summary. Copy file names exactly.',
    needsProject: true,
  },
  {
    name: 'document-look',
    tool: 'look',
    domain: 'knowledge',
    summary: 'Look at a page, a region of a page or an embedded image of a stored document',
    description:
      'See a stored document’s page, a region of it, or an image embedded in it, as an image: a drawing, a ' +
      'section, a photo or a chart. `document` is a file name from files-list or from a hit’s citation line (not the display ' +
      'title), or a document id. `page` starts at 1. `region: [x, y, w, h]` (shares of the page as shown, 0 to 1, origin ' +
      'top left) shows that box, sharper, outlined in blue in its lightened surroundings; `image_index` (from a hit that ' +
      'names an embedded image) returns that image alone at its own resolution. On a large sheet look at the whole page ' +
      'once, then at one to three regions; a region costs about as much as a whole page and shows far more. Returns an ' +
      'image content block, or a sentence saying why it could not.',
    needsProject: true,
    chatOnlyArguments: ['contact_sheet'],
  },
  {
    name: 'ifc-measure',
    tool: 'ifc_measure',
    domain: 'bim',
    summary:
      'Measure distances, areas, topology and spatial relations in a project’s building model',
    description:
      'Measure the project’s IFC (BIM) model: dimensions, distances, areas, clear heights and widths, and spatial relations, each ' +
      'with how it was obtained. Use it when the file does not state the number and the geometry has to be read, or to check a ' +
      'declared number another way; for counts and published values call bim-model-query first. Call `operation: "briefing"` ' +
      'first, once per model: it names the storeys, the property vocabulary this export used, and what this file cannot answer; ' +
      'copy storey and property names from it. Then `find_elements` for GlobalIds, `element`, `relations`, `measure` (one ' +
      'element or a known set), `survey` (one measure across a whole selection, with the spread: use it whenever the question is ' +
      'plural), `element_profile` (every measure that applies to one element), `distance` (centre to centre or between bounding ' +
      'boxes, never a clear dimension), `clearance` (the smallest surface-to-surface gap), `sun_position`, `storey_heights` ' +
      '(structural pitch, not clear room height), `room_inventory` (suspected room uses, a proposal), `fire` (OIB 2 geometry: a ' +
      'height, never a building class), `envelope` (OIB 6 geometry of the whole building; no U-value is calculated), `overhang`, ' +
      '`light_incidence` (the light prism over an opening, as geometry), `view` (a floor plan image for you to look at; never ' +
      'read a number off it), `draw` (the plan as an SVG file for the person) and `shopping_list` (the model’s blind spots as an ' +
      'IDS 1.0 file). Every answer says whether the value is declared by the file, computed from the geometry (with a tolerance ' +
      'to quote) or inferred (a proposal to confirm). `decidable: false` is a finding about the export: report what is missing ' +
      'and the remedy verbatim. Never recompute, round or convert a returned number, and pass only GlobalIds a call returned. ' +
      'A measurement that contradicts a declared quantity is reported as a contradiction with both numbers. The first ' +
      'geometric call on a model costs seconds; later calls are fast.',
    needsProject: true,
  },
  {
    name: 'drawing-measure',
    tool: 'drawing_measure',
    feature: FEATURE_FLAGS.drawingMeasure,
    statedKinds: ['pdf'],
    domain: 'documents',
    summary: 'Read and measure a page of a project’s PDF drawing',
    description:
      'Read and measure a page of a project’s PDF drawing from the file itself: `sheet` first (size, each region’s scale ' +
      'and its state), then the `operation` the question needs. Places are shares of the page, 0 to 1, origin top left. ' +
      'No number where a point ties to no linework, or where the region’s scale is neither calibrated by a person nor ' +
      'corroborated by the sheet’s dimension figures; an estimated scale gives a length with a caveat, never a verdict ' +
      'against `threshold_min` / `threshold_max`. State each number with its interval and provenance; never recompute one ' +
      'or work one out from a printed scale.',
    needsProject: true,
  },
  {
    name: 'dxf-measure',
    tool: 'dxf_measure',
    domain: 'documents',
    summary: 'Measure parcels, buildings, setbacks and layers in a project’s DXF drawing',
    description:
      'Measure a project’s DXF drawing as a site, above all an Austrian cadastral extract (BEV Katastralmappe): parcel areas, ' +
      'neighbours and shared boundary lengths, the buildings on a parcel with coverage, each building’s distance to each ' +
      'boundary, and what remains buildable after the setbacks and limits you pass (from the zoning plan or building code; the ' +
      'drawing holds none). For any other DXF: labels and what each layer holds. Start with `overview`. `document` is the file ' +
      'name from files-list; name parcels as the drawing does (`123/4`, `.57`). Tax-cadastre boundaries are graphic, not ' +
      'binding: quote each answer’s accuracy note with its number. An undecidable answer is a finding about the file. Never ' +
      'recompute, round or convert a returned number.',
    needsProject: true,
  },
  {
    name: 'law-lookup',
    tool: 'law_lookup',
    domain: 'knowledge',
    summary: 'Look up a law at its official source and read the provision',
    description:
      'Answers a legal question with the provisions themselves, from the official law database of the site’s country: ' +
      'statutes (building codes among them), court decisions, and a guideline a law makes binding, for its binding force; ' +
      'a guideline’s content and the office’s own documents are searched in the knowledge base, not here. ' +
      'One call reads the address out of the question (the section, the named law, the state), finds the law in the verified catalogue or searches the database ' +
      'live, reads at most two documents and cuts out the provisions that answer; no document number is needed. ' +
      '`question`: as the person means it, in the law’s language, not search terms. ' +
      '`instrument`: a law’s name, with a section (`§ 63` and the law’s name; up to six a call, and past six it names those ' +
      'it did not read), a document number or a source URL; a section named is cut out by its number; a route address goes ' +
      'in verbatim. `jurisdiction`: the state or province; omitted, it comes from ' +
      '`instrument`, the question, then the site, and the answer says which. `as_of`: YYYY-MM-DD, the version ' +
      'in force that day (a filing day); today or later reads today’s text and says so; a past day is read only from that ' +
      'day’s versions, a miss rather than today’s text. `application`: only for case law, gazettes, drafts or decrees, by the ' +
      'database’s collection id, which a miss names when it is the retry. ' +
      'Returns numbered passages, each with its source, type, clause, a Citation key to quote verbatim and ' +
      'the provision’s text; `structuredContent.sources` holds the same passages as records (citation, title, locus, ' +
      'versionDate, url). A miss says what was searched, which state was assumed and from where, what matched but was ' +
      'not read, and one concrete retry: make that retry once, not a variation of the same call.',
    needsProject: false,
    openWorld: true,
    readsKnowledgeContext: true,
    answersWithSources: true,
  },
] as const satisfies readonly Entry[]

export type BackendOperationName = (typeof ENTRIES)[number]['name']

export const ENGLISH_GLOSSES: readonly (readonly [RegExp, string])[] = [
  [/OIB 2 \(Brandschutz\)/g, 'OIB 2 (fire safety)'],
  [/OIB 6 \(Wärmeschutz\)/g, 'OIB 6 (thermal protection)'],
  [/the Gebäudeklasse hangs on/g, 'the building class hangs on'],
  [/\(Brandübertragung\)/g, '(fire spread to a neighbour)'],
  [/\(unbestimmt, ausgeschlossen\)/g, '(undetermined, excluded)'],
  [/and unbestimmt \(/g, 'and undetermined ('],
  [/Brüstungs- und Sturzhöhe/g, 'sill and head height'],
  [/lichte Raumhöhe/g, 'clear room height'],
  [/a Raumhöhennachweis/g, 'a room-height check'],
  [/the LICHTE Breite and Höhe/g, 'the CLEAR width and height'],
  [/the Lichteinfallswinkel/g, 'the light-incidence angle'],
  [/the BESTIMMUNG/g, 'the PROVISION'],
  [/the lateral Verschwenkung/g, 'the lateral swivel'],
  [/a lichte Breite/g, 'a clear width'],
  [/a lichte Höhe/g, 'a clear height'],
  [/\(Achsabstand\)/g, '(centre to centre)'],
  [/a Fluchtweglänge/g, 'an escape-route length'],
  [/the NUTZBREITE/g, 'the USABLE WIDTH'],
  [/a Wendekreis check/g, 'a turning-circle check'],
  [/the Bestimmung/g, 'the provision'],
]

function glossed<T>(schema: T): T {
  if (Array.isArray(schema)) return schema.map((item) => glossed(item)) as T
  if (typeof schema !== 'object' || schema === null) return schema
  return Object.fromEntries(
    Object.entries(schema).map(([key, value]) => [
      key,
      key === 'description' && typeof value === 'string'
        ? ENGLISH_GLOSSES.reduce((text, [german, english]) => text.replace(german, english), value)
        : glossed(value),
    ]),
  ) as T
}

const NULL_SCHEMA = { type: 'null' }

function isNullSchema(value: unknown): boolean {
  return typeof value === 'object' && value !== null && JSON.stringify(value) === JSON.stringify(NULL_SCHEMA)
}

function compacted<T>(schema: T): T {
  if (Array.isArray(schema)) return schema.map((item) => compacted(item)) as T
  if (typeof schema !== 'object' || schema === null) return schema
  const node = Object.fromEntries(
    Object.entries(schema)
      .filter(([key, value]) => !(key === 'title' && typeof value === 'string') && !(key === 'default' && (value === null || value === '')))
      .map(([key, value]) => [key, compacted(value)]),
  ) as Record<string, unknown>
  const nullable = 'default' in schema && (schema as { default: unknown }).default === null ? node.anyOf : undefined
  if (!Array.isArray(nullable) || nullable.length !== 2 || !nullable.some(isNullSchema)) return node as T
  const { anyOf: _anyOf, ...rest } = node
  return { ...(nullable.find((branch) => !isNullSchema(branch)) as object), ...rest } as T
}

function withoutPythonDocstring(schema: JsonSchemaObject): JsonSchemaObject {
  const { description: _description, ...rest } = schema
  return rest as JsonSchemaObject
}

const PROJECT_ID_SCHEMA = {
  type: 'string',
  description:
    'The project this call reads from, from project-list. The person must be able to chat in it.',
} as const

const OPTIONAL_PROJECT_ID_SCHEMA = {
  type: 'string',
  description:
    'The project this call reads from, from project-list. The person must be able to chat in it. ' +
    'Optional only with `shelf: "base"`, the shared building-law corpus, which belongs to no project.',
} as const

function withProjectId(schema: JsonSchemaObject, optional: boolean): JsonSchemaObject {
  return {
    ...schema,
    properties: {
      projectId: optional ? OPTIONAL_PROJECT_ID_SCHEMA : PROJECT_ID_SCHEMA,
      ...schema.properties,
    },
    required: [...(optional ? [] : ['projectId']), ...(schema.required ?? [])],
  }
}

const STATUS_ONLY_ARGUMENTS = ['conclusion']

function withoutArguments(schema: JsonSchemaObject, dropped: ReadonlySet<string>): JsonSchemaObject {
  if (!schema.properties) return schema
  return {
    ...schema,
    properties: Object.fromEntries(Object.entries(schema.properties).filter(([key]) => !dropped.has(key))),
    ...(schema.required ? { required: schema.required.filter((key) => !dropped.has(key)) } : {}),
  }
}

function build(entry: Entry): BackendOperation {
  const tool = (backendTools.tools as readonly FixtureTool[]).find(
    (candidate) => candidate.name === entry.tool
  )
  if (!tool)
    throw new Error(`backend-tools.schema.json has no tool ${entry.tool} (operation ${entry.name})`)
  const dropped = new Set([...STATUS_ONLY_ARGUMENTS, ...(entry.chatOnlyArguments ?? [])])
  const own = withoutPythonDocstring(withoutArguments(compacted(glossed(tool.inputSchema)), dropped))
  const inputSchema = entry.doorArguments ? { ...own, properties: { ...own.properties, ...entry.doorArguments } } : own
  return {
    name: entry.name,
    domain: entry.domain,
    summary: entry.summary,
    description: entry.description,
    tool: entry.tool,
    inputSchema: entry.needsProject
      ? withProjectId(inputSchema, entry.projectOptionalForBase === true)
      : inputSchema,
    annotations: { title: entry.summary, ...tool.annotations, openWorldHint: entry.openWorld ?? false },
    needsProject: entry.needsProject,
    ...(entry.projectOptionalForBase ? { projectOptionalForBase: true as const } : {}),
    ...(entry.feature ? { feature: entry.feature } : {}),
    ...(entry.statedKinds ? { statedKinds: entry.statedKinds } : {}),
    ...(entry.carriesEditions ? { carriesEditions: true as const } : {}),
    ...(entry.doorArguments ? { doorArguments: Object.keys(entry.doorArguments) } : {}),
    ...(entry.readsKnowledgeContext ? { readsKnowledgeContext: true as const } : {}),
    ...(entry.answersWithSources ? { answersWithSources: true as const } : {}),
  }
}

export const BACKEND_OPERATIONS: readonly BackendOperation[] = ENTRIES.map(build)

export const AGENT_TOOL_FOR: Readonly<Record<string, string>> = { read_passage: 'read_file' }

const OPERATION_NAMES: ToolNames = Object.fromEntries(ENTRIES.map((entry) => [entry.tool, entry.name]))

export function doorText(
  op: Pick<BackendOperation, 'name'>,
  args: Record<string, unknown>,
  text: string,
): string {
  const named = withOperationNames(text, OPERATION_NAMES)
  const literal = args.match === 'exact' || args.match === 'regex'
  if (op.name !== 'knowledge-search') return named
  if (literal) return named
  return fittedHits(withRankedOrderNote(named, args.group_by === 'document'), HIT_TEXT_BUDGET, excerptsOf(args.excerpts))
}

function withDoorText(op: BackendOperation, args: Record<string, unknown>, body: unknown): unknown {
  if (typeof body !== 'object' || body === null || !('result' in body)) return body
  const result = (body as { result: unknown }).result
  const door = (text: string) => doorText(op, args, text)
  if (typeof result === 'string') return { ...body, result: door(result) }
  if (!Array.isArray(result)) return body
  return {
    ...body,
    result: result.map((block) =>
      block && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string'
        ? { ...block, text: door(block.text) }
        : block,
    ),
  }
}

export function findBackendOperation(name: string): BackendOperation | undefined {
  return BACKEND_OPERATIONS.find((op) => op.name === name)
}

const BACKEND_TOOL_TIMEOUT_MS = 120_000

function refusal(status: number, code: string, message: string, details?: unknown): OperationResult {
  return { status, ok: false, body: { error: message, code, ...(details === undefined ? {} : { details }) } }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export function backendRefusal(status: number, body: unknown): OperationResult {
  const detail = isRecord(body) ? body.detail : undefined
  if (typeof detail === 'string' && detail.trim()) return refusal(status, `http_${status}`, detail)
  if (isRecord(detail) && typeof detail.error === 'string') {
    const said = typeof detail.detail === 'string' ? `: ${detail.detail}` : ''
    return refusal(status, detail.error, `The backend refused the call (${detail.error}${said})`, detail.issues)
  }
  return refusal(status, `http_${status}`, `The backend answered HTTP ${status}`)
}

export interface ForwardedTurn {
  readonly signed: SignedTurn
  readonly projectId: string | null
}

function forwardedHeaders({ envelope, decision }: SignedTurn): Record<string, string> {
  return {
    [REQUEST_CONTEXT_HEADER_NAMES.REQUEST_CONTEXT.toLowerCase()]: envelope.header,
    [REQUEST_CONTEXT_HEADER_NAMES.REQUEST_CONTEXT_SIG.toLowerCase()]: envelope.signature,
    ...(decision ? { [TURN_DECISION_HEADER]: decision.header, [TURN_DECISION_SIGNATURE_HEADER]: decision.signature } : {}),
  }
}

function otherProjectRefusal(name: string, own: string | null): OperationResult {
  return refusal(
    403,
    'other_project',
    own
      ? `${name} reads only this conversation's project (${own}) inside the conversation. Leave projectId out, or ask in that project.`
      : `${name} reads no project inside this conversation, which belongs to none. Ask in the project's own conversation.`,
  )
}

async function editionsFor(session: AuthorizedSession, projectId: string | null): Promise<ContextEdition[]> {
  const context = await knowledgeContextForTurn(session.organizationId, projectId, undefined, null, 'operation')
  return context.editions ?? []
}

export async function callBackendOperation(
  name: string,
  args: Record<string, unknown>,
  session: AuthorizedSession,
  options: { projectId?: string; kind: ContextKind; turn?: ForwardedTurn; traceparent?: string }
): Promise<OperationResult> {
  const op = findBackendOperation(name)
  if (!op) return refusal(404, 'unknown_operation', `${name} is not a backend operation`)

  const named = options.projectId?.trim() || undefined
  const turn = options.turn
  if (turn && named && named !== (turn.projectId ?? undefined)) return otherProjectRefusal(op.name, turn.projectId)
  const projectId = named ?? turn?.projectId ?? undefined
  const baseOnly = op.projectOptionalForBase === true && args.shelf === 'base'
  if (op.needsProject && !projectId && !baseOnly) {
    return refusal(
      400,
      'project_required',
      `${op.name} reads one project: pass projectId (from project-list)` +
        (op.projectOptionalForBase ? ', or shelf "base" for the shared building-law corpus' : '')
    )
  }

  const secret = process.env.INTERNAL_API_TOKEN
  const base = getBackendUrl()
  let tokenHeaders: Record<string, string>
  try {
    tokenHeaders = internalServiceHeaders(base)
  } catch (error) {
    if (!(error instanceof InternalServiceUnavailableError)) throw error
    return refusal(503, 'backend_not_configured', 'The BFF cannot sign a request to the backend')
  }
  if (!secret) return refusal(503, 'backend_not_configured', 'The BFF cannot sign a request to the backend')

  const tenant = { organizationId: session.organizationId, userId: session.userId }
  let signed: { readonly envelope: Record<string, string>; readonly knowledgeContext?: KnowledgeContext }
  try {
    signed = await withTenant(tenant, async () => {
      if (projectId) await requireProjectAccess(session, projectId, CHAT_PERMISSIONS)
      const envelope = turn
        ? forwardedHeaders(turn.signed)
        : await signedEnvelopeHeaders(session, secret, { projectId, kind: options.kind })
      if (!op.readsKnowledgeContext) return { envelope }
      return { envelope, knowledgeContext: await knowledgeContextForTurn(session.organizationId, projectId ?? null, undefined, null, 'operation') }
    })
  } catch (error) {
    if (error instanceof TurnBudgetExhaustedError)
      return refusal(429, 'budget_exhausted', error.message)
    if (error instanceof ApiError && (error.status === 403 || error.status === 404)) {
      return refusal(403, 'forbidden', 'You cannot use this project')
    }
    throw error
  }

  const { projectId: _ignored, ...given } = args
  const doorOnly = new Set(op.doorArguments ?? [])
  const toolArguments = Object.fromEntries(Object.entries(given).filter(([key]) => !doorOnly.has(key)))
  const editions = op.carriesEditions ? await editionsFor(session, projectId ?? null) : []

  try {
    const response = await fetch(`${base}/v1/internal/tools/${encodeURIComponent(op.tool)}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(options.traceparent ? { traceparent: options.traceparent } : {}),
        ...signed.envelope,
        ...tokenHeaders,
      },
      body: JSON.stringify({
        arguments: toolArguments,
        door_operation: op.name,
        ...(op.statedKinds ? { stated_kinds: op.statedKinds } : {}),
        ...(editions.length > 0 ? { knowledge_editions: editions } : {}),
        ...(signed.knowledgeContext ? { knowledge_context: signed.knowledgeContext } : {}),
      }),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(BACKEND_TOOL_TIMEOUT_MS),
    })
    const body = await readResponseBody(response)
    return response.ok
      ? { status: response.status, ok: true, body: withDoorText(op, given, body) }
      : backendRefusal(response.status, body)
  } catch (error) {
    const timedOut =
      error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
    return timedOut
      ? refusal(504, 'backend_timeout', `${op.name} did not answer in time`)
      : refusal(503, 'backend_unreachable', 'The backend did not answer')
  }
}

export type McpContentBlock =
  | { readonly type: 'text'; readonly text: string }
  | { readonly type: 'image'; readonly data: string; readonly mimeType: string }

const DATA_URL = /^data:([^;,]+);base64,([\s\S]*)$/

export function toMcpContent(result: unknown): McpContentBlock[] {
  if (typeof result === 'string') return [{ type: 'text', text: result }]
  if (!Array.isArray(result)) return [{ type: 'text', text: JSON.stringify(result) }]
  return result.map((block): McpContentBlock => {
    if (block && typeof block === 'object') {
      const record = block as Record<string, unknown>
      if (record.type === 'text' && typeof record.text === 'string')
        return { type: 'text', text: record.text }
      const url = (record.image_url as { url?: unknown } | undefined)?.url
      const match =
        record.type === 'image_url' && typeof url === 'string' ? DATA_URL.exec(url) : null
      if (match) return { type: 'image', mimeType: match[1] as string, data: match[2] as string }
    }
    return { type: 'text', text: JSON.stringify(block) }
  })
}
