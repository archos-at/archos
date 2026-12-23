import 'server-only'
import { shelfRefusalText, withShelfSchema } from './shelf-word'

import type { Document } from '@/lib/db/schema/documents'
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
import { DEFAULT_EXCERPTS, MAX_EXCERPTS, excerptsOf, withOperationNames, FILES_BROWSE_NAMES, type ToolNames } from './door-text'
import { FEATURE_FLAGS, type KnownFeatureFlag } from '@/lib/authz/feature-flags'
import { resolveJurisdiction } from '@/lib/base-knowledge/context/jurisdiction'
import { releasedJurisdictions } from '@/lib/base-knowledge/context/released-jurisdictions'
import { knowledgeContextForJurisdiction, knowledgeContextForTurn } from '@/lib/base-knowledge/context/service'
import type { ContextEdition, KnowledgeContext } from '@/lib/base-knowledge/context/wire'
import { compacted } from './backend-schema'
import { type Reads, withProjectId } from './backend-project-id'
import { backendRefusal, refusal } from './backend-refusal'
import { LOOK_BUDGET_KEY, type LookPeriod, type LooksSpent } from './look-budget'
import { type ForwardedTurn, forwardedHeaders } from './backend-turn'

export type { OperationResult }
export { backendRefusal }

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
  readonly reads: Reads
  readonly shelfWord?: true
  readonly feature?: KnownFeatureFlag
  readonly statedKinds?: readonly string[]
  readonly carriesEditions?: true
  readonly doorArguments?: readonly string[]
  readonly readsKnowledgeContext?: true
  readonly resolvesJurisdiction?: true
  readonly answersWithSources?: true
  readonly answersWithRecords?: true
  readonly countsLooks?: true
  /** The argument that may name one of the caller's own documents by its id. */
  readonly ownDocumentIn?: string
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
  readonly reads: Reads
  readonly shelfWord?: true
  readonly openWorld?: boolean
  readonly feature?: KnownFeatureFlag
  readonly statedKinds?: readonly string[]
  readonly carriesEditions?: true
  readonly doorArguments?: Readonly<Record<string, unknown>>
  readonly readsKnowledgeContext?: true
  readonly resolvesJurisdiction?: true
  readonly answersWithSources?: true
  readonly answersWithRecords?: true
  readonly countsLooks?: true
  /** The argument that may name one of the caller's own documents by its id. */
  readonly ownDocumentIn?: string
}

class JurisdictionRefusal extends Error {}

const ENTRIES = [
  {
    name: 'knowledge-search',
    tool: 'knowledge_search',
    domain: 'knowledge',
    summary:
      'Search the project’s, the office’s and the building-law documents for quotable passages',
    description:
      'Search the stored documents for quotable passages: the shared OIB corpus (the Austrian building guidelines), ' +
      'the project’s documents and the office shelf. Each hit is an excerpt with its document, clause and page. ' +
      'Call it for any question that needs a passage from a stored document; for a question of building law, ask law-lookup first and search here after it. Rewrite the question into a search query (topic, ' +
      'year); the documents are mostly German, so query in the documents’ language. `jurisdiction` names the state whose binding editions are searched, by full name, alias or territory id; omitted, the project’s site or the office’s default. It is never read out of `query`; an unknown or ambiguous value is refused with the names it accepts. Narrow with `file_name` (an ' +
      'exact name as the file listing shows it), `doc_class` (a document type key such as `oib_guideline`), `title_contains` or `folder` (a ' +
      'folder path; it covers everything below it). `match: "exact"` finds every passage that contains the query literally, ' +
      'plus each matching file with its count and pages; use it for a number, a code, a name or to prove a term appears nowhere, ' +
      'with several spellings separated by `|`; `stemmed: true` also finds the inflected forms of each word (German stemming). ' +
      '`match: "regex"` is the same search with a pattern in Python syntax (case-insensitive, ' +
      '`|` is alternation; for example `MA 37/\\d{6}`); it needs one literal whole word or number it must contain (`MA ?37` has ' +
      'none), or a `folder`, `file_name` or `doc_class` to read in, and a pattern that backtracks is refused. A regex answer also ' +
      'lists every distinct matched string with its count, files and pages. `shelf` reads one shelf ' +
      'only: a project id (from project-list), `office_shelf`, `personal` or `base` (the shared corpus, no `projectId` needed); omitted, every shelf the call can reach is read, the OIB corpus included (with a `projectId` the project’s documents too, without one the office shelf and the shared corpus), so pass the project id for whether something is in the ' +
      'project’s own documents; an exact or regex answer states per shelf how many documents were searched and how many matched. `context` (0 to 3, exact and regex only) adds the lines around every hit as an index. ' +
      '`document_type` (a type key such as `fire_safety_concept`) and `refers_to` (a norm, a law, a plan number or a kind of ' +
      'document) narrow to the documents the reading of each upload found to be that kind or to refer to that, inside the search. ' +
      'A search that stops at its limit says its counts are lower bounds. `group_by: "document"` (ranked search only) returns one ' +
      'entry per document, its best passage and how many passages of the ranked pool it held, for which documents deal with a topic. ' +
      'Returns the platform’s configured number of hits (16 unless raised; the first line counts them) or at most `limit` (1 to 50), under one line per document (id, title, where its edition binds), each as `[n]` with clause and page, its text in lines that start with `> `. ' +
      `In a ranked search the first ${DEFAULT_EXCERPTS} carry their text and the rest are listed by clause and page; \`excerpts\` sets how many carry it. ` +
      'An answer that says its coverage is insufficient lists every hit by place, without text. ' +
      'A `folder` line after them is a folder whose summary matches: a pointer to look inside with `folder`, never a source. ' +
      'A hit marked as a document the agent wrote is knowledge the office approved, never a source for a normative value. When you know ' +
      'which document holds the answer, read that document instead; for the law itself call law-lookup. Never invent a ' +
      'citation or a file name; an empty result says how to retry.',
    reads: 'documents',
    shelfWord: true,
    carriesEditions: true, readsKnowledgeContext: true, resolvesJurisdiction: true,
    answersWithSources: true,
    answersWithRecords: true,
    doorArguments: {
      excerpts: {
        type: 'integer',
        minimum: 0,
        maximum: MAX_EXCERPTS,
        description:
          `Ranked search only: how many of the ranked hits carry their passage text, from the top (default ${DEFAULT_EXCERPTS}). ` +
          'The others are listed by document, clause and page. Raise it to read more passages in one answer.',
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
      'top-level clauses with their pages. `document` with `page` returns exactly that passage; with `clause` (a number such as ' +
      '`3.5`, a table caption, or the label a hit printed) it returns that clause with its subclauses as far as the answer budget ' +
      'reaches, and names those it left out. `pages` (a range such as `4-6`, at most 30 pages) ' +
      'returns those pages in reading order without the overlap between neighbouring chunks, up to about 6k tokens; a read that ' +
      'stopped early ends with a `cursor`, which you pass back with the same `document` to continue. `changes: true` on a change ' +
      'list (the publisher\'s list of what changed in a guideline since its edition before) returns only its marked changes against the edition before, content as `[+…+]` and ' +
      'editorial as `[~…~]`, each with its clause and page: the whole list, or with `clause` that clause and its subclauses. With the page count from ' +
      'files-browse, request every range you need in one round. A deterministic lookup, not a search. Pass ' +
      '`document` exactly as files-browse or a previous hit printed it (its id, a file name or a display title; a title with an edition ' +
      'also answers to the work’s name, its subject in quotes or not: without an edition the one binding in the project is read, and a name two works share is refused with each candidate). `edition` names the edition of a work by its label or year; `jurisdiction` names the state whose binding editions this read is for, by full name, alias or territory id (omitted, the project’s site or the office’s default; an unknown or ambiguous value is refused with the names it accepts). Call it when you know which ' +
      'document and want to know what it covers, or when a hit or a cross-reference points at a clause you have not read. ' +
      '`against`, with `clause` or `page`, returns the same clause or page from two documents verbatim with both citations; ' +
      'the model compares the wording. ' +
      'Returns the document once with its id and where its edition binds, then its passages in document order, each as `[n]` with ' +
      'clause and page and its text in lines that start with `> `; in a script-run `sources` holds the same ' +
      'passages as records (citation, title, locus, page, version read). An outline is an index, not evidence. An unknown ' +
      'name is refused with up to three close names to pass back exactly. When you do not know which document holds the answer, ' +
      'call knowledge-search. A citation from a script-run record goes in `citation` instead of `document` and `page`. `shelf` is the same word as in knowledge-search: `base` reads a document of the shared building-law ' +
      'corpus without a project; a project id, `office_shelf` or `personal` reads that shelf only.',
    reads: 'documents',
    shelfWord: true,
    carriesEditions: true, readsKnowledgeContext: true, resolvesJurisdiction: true,
    answersWithSources: true,
    answersWithRecords: true,
  },
  {
    name: 'files-browse',
    tool: 'files_browse',
    domain: 'documents',
    summary:
      'Read pages of the documents stored in the project and the office as files by path: browse folders and revisions, find files by name pattern, grep wording across documents',
    description:
      'Work through the office’s documents as files under mounts, the way a coding agent works through a repository: ' +
      'list a folder, see its tree and a document’s revisions, find files by name, grep the wording inside documents, read a ' +
      'document by its path. `/project/` holds ' +
      'the project’s documents (pass `projectId`), `/office/` the office shelf, `/chat/` the files dropped into the ' +
      'conversation and `/law/…` the shared building-law corpus; `how: "list"` with `path: "/"` shows the mounts there are. ' +
      '`how` picks what it does. `list`: one folder (`path`), its subfolders with document counts and its files with pages, ' +
      'document type, revision mark and date; `depth` 2 to 4 returns the tree below, each folder with its summary. `shelf`, ' +
      '`name_contains` (words all in the name or title), `doc_class`, an upload date (YYYY-MM-DD), `topic` and `sort: "newest"` ' +
      'narrow it to matching files across every shelf, `offset` and `limit` page them; `shelf: "base"` needs no project. ' +
      '`tree`: a card per folder under `path` (`depth` 1 to 4, default 2) with counts, document-type mix, pages, dates and ' +
      'the current revision, one heading per shelf, for what a project holds and which revision is current. `revisions`: ' +
      'the revisions of one document (`path` or its file name), newest first, with index or date, upload date and what ' +
      'changed; `compare_to` (another revision’s name, or `previous`) shows what changed page by page, tables row by row. ' +
      'A listing is an index, never cited. `glob`: files by name, `pattern` with `*`, `**`, `?`, `[abc]` and `{a,b}`; case and umlaut spellings ' +
      '(an umlaut or its two-letter form) are folded; `path` limits it to a folder. `grep`: wording inside documents, for which files and pages hold a ' +
      'word, a number, a name, a file number or a clause reference, and to prove it stands nowhere else. Literal by default, ' +
      'with case, umlaut spellings, soft hyphens and words split at a line break folded; `mode: "regex"` takes a pattern in ' +
      'Python syntax (case-insensitive), `stemmed: true` also matches inflected forms. `path` limits it to a folder or one ' +
      'document, `glob` filters file names. `output_mode`: `files_with_matches` (default) gives each matching file with its ' +
      'count and pages and how many files were searched, `content` the matching pages as citable passages with `context` ' +
      'lines around each match, `count` the occurrences per file; `max_count` caps the matches. `read`: one document by its ' +
      'path (its file name plus `.md`, or the bare name), `pages` ("3", "3-5", "3,7,11"; at most 30) or `clause` ("3.5.2", ' +
      'a table’s caption); without either the first page and the outline. One citable passage per page, up to about 6k ' +
      'tokens a call; `offset` and `limit` page a text file by lines. A path may end in `@v3` or `@<version id>` for that ' +
      'version. A read or a `content` grep answers each passage with a Citation to quote verbatim, and ' +
      'In a script-run `sources` holds the same passages as records (citation, title, locus, page, version read). It matches ' +
      'words, not meaning: a question worded differently from the documents is knowledge-search’s, and a document named ' +
      'without its path is passage-read’s. Copy paths exactly as a listing printed them.',
    reads: 'documents',
    shelfWord: true,
    answersWithSources: true,
    answersWithRecords: true,
  },
  {
    name: 'document-look',
    tool: 'look',
    domain: 'knowledge',
    summary: 'Look at a page, a region of a page or an embedded image of a stored document',
    description:
      'See a stored document’s page, a region of it, or a draft of this conversation, as an image: a drawing, a section, a ' +
      'photo or a chart; where something lies on a drawing is read off the image, not off the text. `document` is a file ' +
      'name from the file listing or a hit’s citation (not the display title), a document id, or a draft’s path ' +
      '(`/drafts/…`), `@v3` added for a version; empty means the document open on the canvas, then the conversation’s ' +
      'subject. A page people write here (a `.md` file) is shown as they see it, as it stands now: icon, pictures, columns, ' +
      'tables, tick boxes; its formulas and diagrams stand as their source. `page` starts at 1. `region: [x, y, w, h]` (shares of the page as shown, 0 to 1, origin top left, never ' +
      'pixels; a hit’s Region line gives its place) shows that box, sharper, outlined in blue in its lightened ' +
      'surroundings. `run_file` instead of `document`: the `stagedFileId` of a file a script-run returned (PDF, Word, Excel, ' +
      'PowerPoint, PNG or JPEG), while its link lives (an hour). Without `projectId` it reads the conversation’s own files, the office shelf and the shared building-law corpus; a document on the person’s own shelf goes by its id. `contact_sheet: true` tiles up ' +
      'to 16 pages of a draft or a run’s file from `page` on into one numbered image: check every slide of a deck you made. ' +
      '`question`: a second reader, the office’s vision model, answers it from the same crop in lines starting ' +
      '`Gelesen:`, a reading, never a measurement, and costs no look. On a large sheet look at the whole page once, then ' +
      'at one to three regions. Looks are counted for the call’s turn (for a person’s own client, per 5 minutes): at most 12, ' +
      'at most 4 of them whole pages and 3 contact sheets; every answer says how many are left. A look at a document is ' +
      'headed by its id, and in a script-run `looks` holds each look (document, page, region, the reading). Returns an ' +
      'image content block, or a sentence saying why it could not.',
    reads: 'documents',
    answersWithSources: true, answersWithRecords: true,
    countsLooks: true,
    ownDocumentIn: 'document',
  },
  {
    name: 'ifc-measure',
    tool: 'ifc_measure',
    domain: 'bim',
    summary:
      'Measure distances, areas, topology and spatial relations in a project’s building model',
    description:
      'Read the project’s IFC (BIM) model from its geometry, for what only the geometry tells: clear dimensions, distances, ' +
      'unpublished areas and spatial relations (which room a window opens into, which elements bound a room). What the export ' +
      'declares (counts, property values, published quantities, schedules) comes faster from bim-model-query; use this for a ' +
      'number the file does not state, or as a second route to one it does. Call `operation: "briefing"` first, once per ' +
      'model: its storeys and elevations, the exporter’s property vocabulary, and the questions this file cannot answer; copy ' +
      'storey and property names from it verbatim, since an invented name matches nothing and reads like an empty building. ' +
      'Then `find_elements` (GlobalIds by `ifc_type`, `name_contains`, `storey` or `kind`, the input of the others), `element` ' +
      '(one element and the relations it has), `relations` (one `relation` of one element), `measure` (one measure of one ' +
      'element or a known set), `survey` (one measure over a whole selection, each element named, with the spread: use it for ' +
      'a plural question; the spread is the finding), `element_profile` (every measure that applies to one element), ' +
      '`distance` (axes, centroids or boxes of two elements: a centre distance, never a clear dimension), `clearance` (the ' +
      'smallest surface-to-surface gap; one opening’s clear width is `measure` clearWidth), `storey_heights` (slab top to slab ' +
      'top; the clear room height is `measure` clearHeight), `overhang`, `light_incidence` (the light prism over an ' +
      'opening and the elements reaching into it, the host wall included), `fire` (OIB 2 geometry such as the escape level ' +
      'height, never the building class), `envelope` (OIB 6 geometry; a declared U-value is repeated, none derived), ' +
      '`sun_position` (azimuth and altitude at `when`; nothing about shading), `room_inventory` (rooms by a use guessed from ' +
      'their names, always inferred), `view` (a storey plan cut at 1.2 m, returned as an image, about 6 s), `draw` (the same ' +
      'plan as an SVG file for the person, about 5 s) and `shopping_list` (the model’s blind spots as a buildingSMART IDS 1.0 ' +
      'file; offer it when several answers were undecidable). Every value carries its provenance, worded in the summary line: ' +
      'declared („laut Modell …“), computed („gemessen: … (±Toleranz)“, the tolerance is part of the value) or inferred ' +
      '(„vermutlich …“, for a person to confirm); quote that line. `decidable: false` is no error: report the gap in the export ' +
      'and pass on `missing.remedy` verbatim. A computed value that contradicts a declared one is a contradiction: give both. ' +
      'Quote numbers as returned, without rounding, converting or summing a declared quantity from its parts, and pass only ' +
      'GlobalIds a call returned; never read a measurement off a plan from `view` or `draw`. A script-run also gets the ' +
      'evidence: `measurements` (each value with provenance, tolerance, method and the elements it was read from), `reads` ' +
      '(the model read), `read` (the outcome) and `data` (the engine’s whole answer as JSON). `briefing`, `find_elements` and ' +
      '`element` are instant; the first geometric call on a model takes seconds, later ones milliseconds.',
    reads: 'project',
    answersWithRecords: true,
  },
  {
    name: 'drawing-measure',
    tool: 'drawing_measure',
    feature: FEATURE_FLAGS.drawingMeasure,
    statedKinds: ['pdf'],
    domain: 'documents',
    summary: 'Read and measure a page of a project’s PDF drawing',
    description:
      'Read and measure a page of a project’s PDF drawing (a floor plan, a section, a site plan plotted from CAD) from the ' +
      'file itself: its printed figures as text, its linework as geometry. Places are shares of the page as shown, 0 to 1, ' +
      'origin top left, as a look’s `region`: look at the page first to see where things are, then pass points as [x, y]. ' +
      '`sheet` first, once per page: size, format, whether it is a scan, each region’s scale with its state, the unit ' +
      'convention. `figures`: printed figures in `region`, filtered by `query` or `kind`. `rooms`: the room stamps as printed. ' +
      '`text_overlaps`: printed figures lying on top of each other, worst first. `scale_check`: whether the page’s dimension ' +
      'figures corroborate the scale hinted for `region`. `clearance`: the clear width between two lines, `from` and `to` ' +
      'placed near the two faces; with two lines in reach it returns the crossings and no number, and you call again with ' +
      '`between`: [i, j]. `distance`: between two points, each moved to the line end or corner within reach. `path`, `area`: ' +
      'along or inside `points`. `room`: the area of the room around `from`, from its walls, doors closed. `rooms_detected`: ' +
      'every room of the page in one pass with outline, area and interval, its stamp, whether the printed area agrees, and the ' +
      'total. `count`: how often one kind of symbol occurs in `region` (none: the page), named in `what`, pointed at with ' +
      '`from`, or both; sure and unsure apart. `threshold_min` / `threshold_max` (m or m², from the requirement you looked up) ' +
      'make the answer say met, not_met or undecidable. A scale is verified (a person calibrated it), estimated (the sheet’s ' +
      'own figures corroborate a hinted scale) or uncalibrated: an estimated scale gives a length with a caveat and never a ' +
      'verdict, an uncalibrated one no number. `snap: false` takes points as given. To keep a measurement, place it with ' +
      'annotation-create (shape `line`, `path` or `polygon`) on the points answered. No number and undecidable are answers: ' +
      'report the reason and the remedy as given, never work a length out from a printed scale, and quote every number with ' +
      'its interval and provenance. In a script-run `read` holds the document, the page and the measured shape (points, ' +
      'value, unit, basis, scale); `data.content` holds every row of `rooms_detected` (`rooms`: `name`, `stamp`, `printedArea`, ' +
      '`points` and the `measurement` with value, low, high, provenance and `printedCheck`), `figures`, `rooms` and `count`; ' +
      '`counts` the places a count found, as regions of the page.',
    reads: 'project',
    answersWithRecords: true,
  },
  {
    name: 'dxf-measure',
    tool: 'dxf_measure',
    domain: 'documents',
    summary: 'Measure parcels, buildings, setbacks and layers in a project’s DXF drawing',
    description:
      'Measure a project’s DXF drawing as geometry, not as a picture, above all an Austrian cadastral extract (BEV ' +
      'Katastralmappe). `overview` first, once per file: what the drawing is (cadastral map or not, KG, coordinate system, ' +
      'unit), how many parcels and buildings, its layers. `parcels`: every parcel as a row (KG, cadastre, area, built-up area ' +
      'and coverage, neighbours); `parcels` names some. `parcel` (with `parcel`): area, perimeter, enclosing rectangle, ' +
      'boundary length per neighbour and to the edge of the extract, the buildings on it. `setbacks`: each building’s shortest ' +
      'distance to each neighbour’s boundary. `buildable`: the parcel minus a band along each boundary (`setback_m` for every ' +
      'side, `setbacks` per neighbour parcel in metres) and what `coverage_limit` (0.4 or 40) and `density_limit` (a ' +
      'floor-area ratio such as 1.2) allow; pass these from the zoning plan or the building code (look them up first), the ' +
      'drawing holds none. `distance`: the shortest distance between two things in `between` (parcel numbers or `building N`). ' +
      '`texts`: labels containing `query`, with layer, position and parcel. `layers`: what each layer holds. `document` is the ' +
      'file name as the project’s file listing shows it; empty means the document open on the canvas or the conversation’s subject; ' +
      '`building_layers` names the layers of building outlines in a DXF that is not a cadastral map. Name parcels as the ' +
      'drawing does (`123/4`, `.57`). Tax-cadastre boundaries are graphic, not legally binding: quote each answer’s accuracy ' +
      'note with its number. An undecidable answer is a finding about the file: report what is missing and the remedy. ' +
      'Quote every number as returned, never recomputed, rounded or converted. In a script-run `reads` names the file and ' +
      'what was measured; `read.status` is `error` for an undecidable answer.',
    reads: 'project',
    answersWithRecords: true,
  },
  {
    name: 'law-lookup',
    tool: 'law_lookup',
    domain: 'knowledge',
    summary: 'Look up a law at its official source and read the provision',
    description:
      'Reads a law at its official source by explicit citation; it never parses a question. `view`: "passages" (default) fetches a law and returns the addressed provisions; ' +
      '"editions" reads the base knowledge’s binding data for a work in a state without a search. `instrument`: the law’s title, a document number or an official URL; for editions the work’s title or designation. Put sections in `provisions`, not here. ' +
      '`provisions`: explicit citations in the law’s language, up to six (e.g. `§ 63`, `§ 63 Abs 1` or `§§ 75 and 81`); each is cut out by number and subsection; omitted with a law that has sections returns its table of contents as an index, never a guess; a provision not printed is named with why. ' +
      '`query`: search words, answered with the text of the provisions that hold every one of them, in `instrument` when it is named and else in all law in force; one word the law itself uses finds most, and it is never parsed for a section, date or state. `jurisdiction`: the state or province, or the country for national law (a full name, alias or territory id); omitted, this turn’s project site or the office’s default; an unknown or ambiguous value is refused with the names it accepts. ' +
      '`as_of`: YYYY-MM-DD, the version in force that day; today or later reads today’s text and says so, a past day reads only that day’s versions (a miss rather than today’s text). `application`: only for case law, gazettes, drafts or decrees, by the database’s collection id; default statutes. ' +
      'Returns numbered passages under their law, each with its id, clause, version day and whether it is in force today, and text in lines that start with `> `; a script-run `sources` holds the same records. "editions" answers with the binding rows and periods for that state and day. A miss says what was searched, which state was assumed and from where, what matched but was not read, and one concrete retry.',
    reads: 'law',
    openWorld: true,
    readsKnowledgeContext: true, resolvesJurisdiction: true,
    answersWithSources: true,
  },
] as const satisfies readonly Entry[]

export type BackendOperationName = (typeof ENTRIES)[number]['name']

const ENGLISH_GLOSSES: readonly (readonly [RegExp, string])[] = [
  [/OIB 2 \(Brandschutz\)/g, 'OIB 2 (fire safety)'],
  [/OIB 6 \(Wärmeschutz\)/g, 'OIB 6 (thermal protection)'],
  [/the Gebäudeklasse hangs on/g, 'the building class hangs on'],
  [/\(Brandübertragung\)/g, '(fire spread to a neighbour)'],
  [/\(unbestimmt, ausgeschlossen\)/g, '(undetermined, excluded)'],
  [/and unbestimmt \(/g, 'and undetermined ('],
  [/Brüstungs- und Sturzhöhe/g, 'sill and head height'],
  [/lichte Raumhöhe/g, 'clear room height'],
  [/a Raumhöhennachweis/g, 'a room-height check'],
  [/the Lichteinfallswinkel/g, 'the light-incidence angle'],
  [/the lateral Verschwenkung/g, 'the lateral swivel'],
  [/\(Achsabstand\)/g, '(centre to centre)'],
  [/a Fluchtweglänge/g, 'an escape-route length'],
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

function withoutPythonDocstring(schema: JsonSchemaObject): JsonSchemaObject {
  const { description: _description, ...rest } = schema
  return rest as JsonSchemaObject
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
  const dropped = new Set(STATUS_ONLY_ARGUMENTS)
  const own = withoutPythonDocstring(withoutArguments(compacted(glossed(tool.inputSchema)), dropped))
  const withDoor = entry.doorArguments ? { ...own, properties: { ...own.properties, ...entry.doorArguments } } : own
  const inputSchema = entry.shelfWord ? withShelfSchema(withDoor) : withDoor
  return {
    name: entry.name,
    domain: entry.domain,
    summary: entry.summary,
    description: entry.description,
    tool: entry.tool,
    inputSchema: withProjectId(inputSchema, entry.reads),
    annotations: { title: entry.summary, ...tool.annotations, openWorldHint: entry.openWorld ?? false },
    reads: entry.reads,
    ...(entry.shelfWord ? { shelfWord: true as const } : {}),
    ...(entry.feature ? { feature: entry.feature } : {}),
    ...(entry.statedKinds ? { statedKinds: entry.statedKinds } : {}),
    ...(entry.carriesEditions ? { carriesEditions: true as const } : {}),
    ...(entry.doorArguments ? { doorArguments: Object.keys(entry.doorArguments) } : {}),
    ...(entry.readsKnowledgeContext ? { readsKnowledgeContext: true as const } : {}),
    ...(entry.resolvesJurisdiction ? { resolvesJurisdiction: true as const } : {}),
    ...(entry.answersWithSources ? { answersWithSources: true as const } : {}),
    ...(entry.answersWithRecords ? { answersWithRecords: true as const } : {}),
    ...(entry.countsLooks ? { countsLooks: true as const } : {}),
    ...(entry.ownDocumentIn ? { ownDocumentIn: entry.ownDocumentIn } : {}),
  }
}

export const BACKEND_OPERATIONS: readonly BackendOperation[] = ENTRIES.map(build)

const OPERATION_NAMES: ToolNames = {
  ...Object.fromEntries(ENTRIES.map((entry) => [entry.tool, entry.name])),
  ...FILES_BROWSE_NAMES,
}

const LITERAL_MATCHES: ReadonlySet<unknown> = new Set(['exact', 'regex'])

function askedExcerpts(op: BackendOperation, args: Record<string, unknown>): { excerpts?: number } {
  if (!op.doorArguments?.includes('excerpts') || LITERAL_MATCHES.has(args.match)) return {}
  return { excerpts: excerptsOf(args.excerpts) }
}

export function doorText(text: string): string {
  return withOperationNames(text, OPERATION_NAMES)
}

function withDoorText(body: unknown): unknown {
  if (typeof body !== 'object' || body === null || !('result' in body)) return body
  const result = (body as { result: unknown }).result
  if (typeof result === 'string') return { ...body, result: doorText(result) }
  if (!Array.isArray(result)) return body
  return {
    ...body,
    result: result.map((block) =>
      block && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string'
        ? { ...block, text: doorText(block.text) }
        : block,
    ),
  }
}

export function findBackendOperation(name: string): BackendOperation | undefined {
  return BACKEND_OPERATIONS.find((op) => op.name === name)
}

const BACKEND_TOOL_TIMEOUT_MS = 120_000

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

function missingArguments(op: BackendOperation, args: Record<string, unknown>): string[] {
  return (op.inputSchema.required ?? []).filter((key) => key !== 'projectId' && (args[key] === undefined || args[key] === null))
}

async function contextForJurisdiction(
  organizationId: string,
  projectId: string | null,
  turnContext: KnowledgeContext,
  territoryId: string
): Promise<KnowledgeContext> {
  const leaf = turnContext.gate?.leaves?.[0]
  const chain = leaf ? (turnContext.chains?.[leaf.territoryId] ?? []) : []
  if (leaf?.basis === 'project' && (leaf.territoryId === territoryId || chain.includes(territoryId))) return turnContext
  return knowledgeContextForJurisdiction(organizationId, projectId, territoryId)
}

export async function callBackendOperation(
  name: string,
  args: Record<string, unknown>,
  session: AuthorizedSession,
  options: {
    projectId?: string
    kind: ContextKind
    turn?: ForwardedTurn
    traceparent?: string
    looks?: LooksSpent & { readonly period: LookPeriod }
    document?: Pick<Document, 'collectionName'>
    licensedText?: true
  },
): Promise<OperationResult> {
  const op = findBackendOperation(name)
  if (!op) return refusal(404, 'unknown_operation', `${name} is not a backend operation`)

  const named = options.projectId?.trim() || undefined
  const turn = options.turn
  if (turn && named && named !== (turn.projectId ?? undefined)) return otherProjectRefusal(op.name, turn.projectId)
  const projectId = named ?? turn?.projectId ?? undefined
  const missing = missingArguments(op, args)
  if (missing.length > 0) {
    return refusal(
      400,
      'missing_argument',
      `${op.name} needs ${missing.join(' and ')}. describe-operation with { name: "${op.name}" } shows its input.`
    )
  }
  if (!projectId && args.shelf === 'project') return refusal(400, 'project_required', shelfRefusalText(op.name, args.shelf, true))
  if (!projectId && !turn && op.reads === 'project') {
    return refusal(400, 'project_required', `${op.name} measures in one project: pass projectId (from project-list)`)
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
  let signed: { readonly envelope: Record<string, string>; readonly knowledgeContext?: KnowledgeContext; readonly jurisdiction?: string }
  try {
    signed = await withTenant(tenant, async () => {
      if (projectId) await requireProjectAccess(session, projectId, CHAT_PERMISSIONS)
      const envelope = turn
        ? forwardedHeaders(turn.signed)
        : await signedEnvelopeHeaders(session, secret, { projectId, kind: options.kind, ...(options.document ? { document: options.document } : {}) })
      if (!op.readsKnowledgeContext) return { envelope }
      const turnContext = await knowledgeContextForTurn(session.organizationId, projectId ?? null, undefined, null, 'operation')
      const token = op.resolvesJurisdiction && typeof args.jurisdiction === 'string' ? args.jurisdiction.trim() : ''
      if (!token) return { envelope, knowledgeContext: turnContext }
      const resolved = resolveJurisdiction(await releasedJurisdictions(session.organizationId), turnContext, token)
      if (!resolved.ok) throw new JurisdictionRefusal(resolved.message)
      const jurisdiction = resolved.jurisdiction.territoryId
      return { envelope, jurisdiction, knowledgeContext: await contextForJurisdiction(session.organizationId, projectId ?? null, turnContext, jurisdiction) }
    })
  } catch (error) {
    if (error instanceof JurisdictionRefusal)
      return refusal(400, 'invalid_jurisdiction', error.message)
    if (error instanceof TurnBudgetExhaustedError)
      return refusal(429, 'budget_exhausted', error.message)
    if (error instanceof ApiError && (error.status === 403 || error.status === 404)) {
      return refusal(403, 'forbidden', 'You cannot use this project')
    }
    throw error
  }

  const { projectId: _project, idempotencyKey: _doorKey, ...given } = args
  const doorOnly = new Set(op.doorArguments ?? [])
  const toolArguments = {
    ...Object.fromEntries(Object.entries(given).filter(([key]) => !doorOnly.has(key))),
    ...(signed.jurisdiction ? { jurisdiction: signed.jurisdiction } : {}),
  }
  const editions = !op.carriesEditions ? [] : signed.knowledgeContext ? (signed.knowledgeContext.editions ?? []) : await editionsFor(session, projectId ?? null)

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
        ...(op.countsLooks && options.looks ? { [LOOK_BUDGET_KEY]: options.looks } : {}),
        ...(options.licensedText ? { licensed_text: true } : {}),
        ...askedExcerpts(op, given),
      }),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(BACKEND_TOOL_TIMEOUT_MS),
    })
    const body = await readResponseBody(response)
    return response.ok
      ? { status: response.status, ok: true, body: withDoorText(body) }
      : backendRefusal(response.status, body)
  } catch (error) {
    const timedOut =
      error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
    return timedOut
      ? refusal(504, 'backend_timeout', `${op.name} did not answer in time`)
      : refusal(503, 'backend_unreachable', 'The backend did not answer')
  }
}

export { type McpContentBlock, toMcpContent } from './mcp-content'
