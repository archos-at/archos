export interface ConsumerTest {
  file: string
  name: string
}

export type KnowledgeConsumer =
  | { element: string; consumer: string; test: ConsumerTest }
  | { element: string; awaits: string }

const STORE = 'apps/workspace/bff/base-knowledge/store/repository.ts'
const SERVICE = 'apps/workspace/bff/base-knowledge/office/service.ts'
const TURN = 'apps/workspace/bff/base-knowledge/office/turn-block.ts'
const STORE_SPEC = 'apps/workspace/bff/base-knowledge/store/repository.integration.spec.ts'
const SERVICE_SPEC = 'apps/workspace/bff/base-knowledge/office/service.spec.ts'
const TURN_SPEC = 'apps/workspace/bff/base-knowledge/office/turn-block.spec.ts'
const FRESHNESS_SPEC = 'apps/workspace/bff/base-knowledge/office/freshness.spec.ts'
const TEXT_USE_SPEC = 'apps/workspace/bff/base-knowledge/office/text-use.spec.ts'
const OFFICE_FILTER_SPEC = 'packages/knowledge-layer/tests/test_vector_store_office_filter.py'
const INDEX_SPEC = 'apps/files/service/src/outside/index/against_stores.rs'
const LICENCE = 'packages/agent/src/agent/common/licensed_text.py'
const LICENCE_SPEC = 'packages/agent/tests/common/test_licensed_seam.py'

const ISOLATION = { file: STORE_SPEC, name: 'reads a proposal back to its office, and to no other office' }
const HEADS = { file: STORE_SPEC, name: 'moves the heads on confirmation, records the first check, and keeps the proposal in the history' }
const APPEND_ONLY = { file: STORE_SPEC, name: 'refuses to update or delete a revision, a body or a check on its own' }
const CROSS_OWNER = { file: STORE_SPEC, name: 'refuses a copy on another office’s edition, and a tenant write of a platform row' }
const RESIDUE = { file: STORE_SPEC, name: 'leaves nothing behind once the document is deleted' }
const UNLISTED = { file: STORE_SPEC, name: 'takes an entry off the norms and back with its heads, values and checks, and lets a new proposal replace it' }
const PROPOSAL = { file: SERVICE_SPEC, name: 'takes what the caller read over what the reading guessed, and says whose values they are' }
const NAMED = { file: TURN_SPEC, name: 'names the standard, its edition and its file, and no check date that would change the turn context' }
const DIRECTIVE = { file: TURN_SPEC, name: 'applies an MA 37 directive in Vienna, not in Graz, and says when the authority is unknown' }


const CHAIN_RESOLVE = 'apps/workspace/bff/base-knowledge/chain/resolve.ts'
const CHAIN_TEXT = 'apps/workspace/bff/base-knowledge/chain/text.ts'
const CHAIN_LOAD = 'apps/workspace/bff/base-knowledge/chain/load.ts'
const CHAIN_MIGRATION = 'apps/workspace/migrations/0211_country_pack.sql'
const RESOLVE_SPEC = 'apps/workspace/bff/base-knowledge/chain/resolve.spec.ts'
const TEXT_SPEC = 'apps/workspace/bff/base-knowledge/chain/text.spec.ts'
const CHAIN_SPEC = 'apps/workspace/bff/base-knowledge/chain/chain.integration.spec.ts'
const CONTEXT_RESOLVE = 'apps/workspace/bff/base-knowledge/context/resolve.ts'
const EDGE_CASES = 'evals/base-knowledge/edge_cases.yaml'
const ROUTE_WBTV = { file: RESOLVE_SPEC, name: 'route-wbtv-oib2: in Wien the WBTV declares OIB-RL 2 in its 2023 edition, with the route' }
const ASOF_VIENNA = { file: RESOLVE_SPEC, name: 'asof-vienna: Wien binds RL 6 in 2023 before 2026-07-15 and in 2025 from that day' }
const DEVIATION = { file: RESOLVE_SPEC, name: 'deviation-wbtv-pkt: a WBTV clause displaces an OIB-RL 2 Punkt in Wien, and nowhere else' }
const OFFICE_ROUTE = { file: RESOLVE_SPEC, name: 'E37: an office relation makes a DIN edition binding as office_maintained, and a platform relation displaces it' }
const CROSS_PACK = { file: RESOLVE_SPEC, name: 'li-sia500: Liechtenstein law reaches SIA and VKF works in another pack through relations' }
const LEGACY_PARENTS = { file: 'apps/workspace/bff/base-knowledge/platform/records.spec.ts', name: 'writes the older builds’ parent_ids and dated_parents from parents' }
const EVERY_KIND = { file: RESOLVE_SPEC, name: '%s reads as its kind and route say' }
const CHAIN_NAMED = { file: TEXT_SPEC, name: 'names what binds in Wien, why, and the clause the Land displaces' }
const STYRIA_DB = { file: CHAIN_SPEC, name: 'reads the chain for Steiermark: OIB-RL 2 binds in 2019, and 2023 only guides (defect 7)' }
const REACHED = { file: CHAIN_SPEC, name: 'reads a record of another pack only where a released relation reaches it, and not after its rollback' }
const RELATION_GUARDS = { file: CHAIN_SPEC, name: 'keeps a relation append-only, and refuses a platform relation to an office record' }
const TIME_READ = 'apps/workspace/bff/base-knowledge/time/repository.ts'
const PLATFORM_TERRITORIES = 'apps/workspace/bff/base-knowledge/platform/territories.ts'
const TIME_READ_TEST = {
  file: 'apps/workspace/bff/base-knowledge/time/time.integration.spec.ts',
  name: 'reads the released editions with their dates, transition and history start',
}

const PLATFORM_SPEC = 'apps/workspace/bff/base-knowledge/platform/platform.integration.spec.ts'
const GOLDEN_REPOSITORY = 'apps/workspace/bff/base-knowledge/golden/repository.ts'
const GOLDEN_TURN = 'apps/workspace/bff/base-knowledge/golden/turn.ts'
const GOLDEN_SCORE = 'apps/workspace/bff/base-knowledge/golden/score.ts'
const GOLDEN_SPEC = 'apps/workspace/bff/base-knowledge/golden/golden-run.integration.spec.ts'
const GOLDEN_RUN = { file: GOLDEN_SPEC, name: 'runs the released cases: each asked once, scored against its case, with seconds and the ledger’s cost' }
const GOLDEN_TENANT = { file: GOLDEN_SPEC, name: 'shows a tenant no case, no run and no verdict' }
const GOLDEN_SCORED = {
  file: 'apps/workspace/bff/base-knowledge/golden/score.spec.ts',
  name: 'passes an answer that states the value, names the edition and cites the clause',
}
const GOLDEN_TURNS = {
  file: 'apps/workspace/bff/base-knowledge/golden/score.spec.ts',
  name: 'scores each turn against its own expectations and the case’s must-nots',
}
const PLATFORM_STORE = 'apps/workspace/bff/base-knowledge/platform/store.ts'
const PLATFORM_COMPARISONS = 'apps/workspace/bff/base-knowledge/platform/comparison-store.ts'
const PLATFORM_RELEASE = 'apps/workspace/bff/base-knowledge/platform/release.ts'
const PLATFORM_READ = 'apps/workspace/bff/base-knowledge/platform/office-read.ts'
const RECORD_VISIBILITY = 'apps/workspace/bff/base-knowledge/store/visibility.ts'
const PLATFORM_INDEXING = 'apps/workspace/bff/base-knowledge/platform/indexing.ts'
const PLATFORM_ENTITLEMENTS = 'apps/workspace/bff/base-knowledge/platform/entitlements.ts'
const PLATFORM_VALIDATE = 'apps/workspace/bff/base-knowledge/platform/validate.ts'
const REVIEW_FOUR_EYES = {
  file: PLATFORM_SPEC,
  name: 'refuses a verdict by the request’s own author (four eyes), and takes the expert’s with its source',
}
const ROUND_TRIP = { file: PLATFORM_SPEC, name: 'a rollback round trip: each head returns to where it was, and every move is kept' }
const LISTING = {
  file: PLATFORM_SPEC,
  name: 'a second office reads the platform’s records once entitled to Austria, and is told of no norm listed without text',
}
const MA37 = { file: PLATFORM_SPEC, name: 'excludes an MA 37 directive for a project in Graz, and applies it in Vienna, by the competence rulesets' }
const INDEXED = { file: PLATFORM_SPEC, name: 'gives a published text its indexing run, and reads it indexed once the corpus has its chunks' }
const INDEX_FAILED = { file: PLATFORM_SPEC, name: 'records a corpus that does not know the file as failed, with why' }
const INDEXED_ONCE = { file: 'apps/workspace/bff/base-knowledge/platform/texts.integration.spec.ts', name: 'indexes a text once: a retry after its ingest is done only titles it' }
const ALONE_SPEC = 'apps/workspace/bff/base-knowledge/platform/approve-alone.integration.spec.ts'
const PLATFORM_SERVICE = 'apps/workspace/bff/base-knowledge/platform/service.ts'
const APPROVED_ALONE = {
  file: ALONE_SPEC,
  name: 'approves alone with the permission and a reason: audited, marked on the request and its releases, a second review due',
}
const EVERY_ROLE = { file: ALONE_SPEC, name: 'owes a second review in every role approved alone, each from somebody holding that role' }
const COMPARED = {
  file: 'apps/workspace/bff/base-knowledge/platform/handed-over-approval.integration.spec.ts',
  name: 'approves a record whose quote the platform fetched itself, and shows for whom and with which page it was compared',
}
const WITHDRAWN = {
  file: 'apps/workspace/bff/base-knowledge/platform/handed-over-approval.integration.spec.ts',
  name: 'takes a comparison back when its source is rolled back, and counts no source whose second review is due',
}
const PLATFORM_READINGS = 'apps/workspace/bff/base-knowledge/platform/reading-store.ts'
const READ_TWICE = {
  file: 'apps/workspace/bff/base-knowledge/platform/handed-over-approval.integration.spec.ts',
  name: 'approves nothing the second reader doubts, keeps the doubt for the person, and asks for no second opinion on the same entry',
}
const SECOND_REVIEW_KEPT = { file: ALONE_SPEC, name: 'keeps the author from giving the second review themselves' }
const CARRY = 'apps/workspace/bff/base-knowledge/platform/carry.ts'
const CARRIED = { file: 'apps/workspace/bff/base-knowledge/platform/carry.integration.spec.ts', name: 'carries both to stable, decided `carried`, once the right bytes are fetched' }
const FOUR_EYES = { file: PLATFORM_SPEC, name: 'refuses an approval by the request’s own author (four eyes)' }
const RACE = { file: PLATFORM_SPEC, name: 'publishes to stable only after preview, and refuses a record released by another request since' }
const COMPETENCE_IDS = { file: 'apps/workspace/bff/base-knowledge/platform/validate.spec.ts', name: 'names a competence territory that is not imported, by pointer' }
const SEAT = {
  file: 'apps/workspace/bff/base-knowledge/platform/validate.spec.ts',
  name: 'names a seat territory that is not imported, and a territory outside the request’s country, by pointer',
}
const ONBOARDING_SPEC = 'apps/workspace/bff/agent-api/onboarding-door.integration.spec.ts'
const PLATFORM_CAPTURES = 'apps/workspace/bff/base-knowledge/platform/captures.ts'
const CAPTURED = {
  file: ONBOARDING_SPEC,
  name: 'captures the pages: fetched through the source reader, or supplied by the operator, and refuses a host off the source',
}
const QUOTES_CHECKED = { file: ONBOARDING_SPEC, name: 'names every mistake of the draft by record, check and JSON Pointer, and writes nothing of a refused batch' }
const SOURCES_CHECKED = {
  file: ONBOARDING_SPEC,
  name: 'approves only on the person’s yes, never the author’s, and only once the operator-supplied sources were checked',
}
const FETCHED_THROUGH = {
  file: 'apps/workspace/bff/base-knowledge/platform/texts.integration.spec.ts',
  name: 'holds a page captured through a source its own draft proposes, as it holds a pasted one',
}
const TIME = 'S11 (time and editions): a territory valid at the project’s reference date, mergers by successor'
const SETUP = 'S9 (setup facts): competence by authority function, and authority identifiers (PVOG, Behördenkennzahl)'
const ADDRESS = 'S12 (address resolution): a territory found by its name, kind or register alias'

const SYNTH_SPEC = 'apps/workspace/bff/agent-api/synthetic-country-door.integration.spec.ts'
const PLATFORM_SOURCES = 'apps/workspace/bff/base-knowledge/platform/sources.ts'
const PLATFORM_RECORDS = 'apps/workspace/bff/base-knowledge/platform/records.ts'
const PLATFORM_MONITOR = 'apps/workspace/bff/base-knowledge/platform/monitor.ts'
const SOURCE_KC7 = { file: SYNTH_SPEC, name: 'imports the fixture territory and proposes the source, refused by KC-7 until its fixture is on its hosts' }
const SOURCE_TESTING = { file: SYNTH_SPEC, name: 'opens the draft source’s hosts to its own request only, for testing' }
const SOURCE_REVIEWED = { file: SYNTH_SPEC, name: 'needs counsel’s approval for an advice policy: one domain expert’s yes leaves it submitted' }
const SOURCE_KEY = { file: SYNTH_SPEC, name: 'reads the published source’s state, and takes its key only on the person’s yes, never giving it back' }
const SOURCE_MONITOR = { file: SYNTH_SPEC, name: 'opens one change request when the source changes, never publishes, and the agent finds it by origin' }

export const KNOWLEDGE_CONSUMERS: readonly KnowledgeConsumer[] = [
  { element: 'knowledge_records.id', consumer: STORE, test: ISOLATION },
  { element: 'knowledge_records.organization_id', consumer: STORE, test: ISOLATION },
  { element: 'knowledge_records.type', consumer: STORE, test: ISOLATION },
  { element: 'knowledge_records.head_revision_id', consumer: STORE, test: HEADS },
  { element: 'knowledge_records.document_id', consumer: STORE, test: RESIDUE },
  { element: 'knowledge_records.created_by', consumer: STORE, test: ISOLATION },
  { element: 'knowledge_records.created_at', consumer: STORE, test: ISOLATION },
  { element: 'knowledge_records.unlisted_at', consumer: STORE, test: UNLISTED },
  { element: 'knowledge_records.unlisted_head_revision_id', consumer: STORE, test: UNLISTED },
  { element: 'knowledge_revisions.revision_id', consumer: STORE, test: HEADS },
  { element: 'knowledge_revisions.record_id', consumer: STORE, test: HEADS },
  { element: 'knowledge_revisions.record_type', consumer: STORE, test: HEADS },
  { element: 'knowledge_revisions.organization_id', consumer: STORE, test: ISOLATION },
  { element: 'knowledge_revisions.created_by', consumer: STORE, test: APPEND_ONLY },
  { element: 'knowledge_revisions.created_at', consumer: STORE, test: HEADS },
  { element: 'knowledge_revisions.provenance', consumer: SERVICE, test: PROPOSAL },
  { element: 'knowledge_work_revisions.revision_id', consumer: STORE, test: HEADS },
  { element: 'knowledge_work_revisions.record_id', consumer: STORE, test: HEADS },
  { element: 'knowledge_work_revisions.organization_id', consumer: STORE, test: ISOLATION },
  { element: 'knowledge_work_revisions.kind', consumer: TURN, test: NAMED },
  { element: 'knowledge_work_revisions.title', consumer: TURN, test: NAMED },
  { element: 'knowledge_work_revisions.identifiers', consumer: CHAIN_LOAD, test: { file: CHAIN_SPEC, name: 'reads a work’s identifiers at its source as its sourceRefs, by scheme, and nothing else of them' } },
  { element: 'knowledge_work_revisions.territory_ids', consumer: SERVICE, test: PROPOSAL },
  { element: 'knowledge_work_revisions.issuer', consumer: SERVICE, test: PROPOSAL },
  { element: 'knowledge_work_revisions.addressees', consumer: TURN, test: DIRECTIVE },
  { element: 'knowledge_work_revisions.history_available_from', consumer: TIME_READ, test: TIME_READ_TEST },
  { element: 'knowledge_edition_revisions.revision_id', consumer: STORE, test: HEADS },
  { element: 'knowledge_edition_revisions.record_id', consumer: STORE, test: HEADS },
  { element: 'knowledge_edition_revisions.organization_id', consumer: STORE, test: ISOLATION },
  { element: 'knowledge_edition_revisions.work_id', consumer: STORE, test: CROSS_OWNER },
  { element: 'knowledge_edition_revisions.label', consumer: TURN, test: NAMED },
  { element: 'knowledge_edition_revisions.issued_on', consumer: SERVICE, test: PROPOSAL },
  { element: 'knowledge_edition_revisions.in_force_from', consumer: TIME_READ, test: TIME_READ_TEST },
  { element: 'knowledge_edition_revisions.in_force_to', consumer: TIME_READ, test: TIME_READ_TEST },
  { element: 'knowledge_edition_revisions.transition', consumer: TIME_READ, test: TIME_READ_TEST },
  { element: 'knowledge_edition_revisions.applies_when', consumer: CHAIN_LOAD, test: { file: CHAIN_SPEC, name: 'reads an edition’s scope, its scope words and the page its text opens at (0221, 0348, ADR-0178)' } },
  { element: 'knowledge_edition_revisions.scope_terms', consumer: CHAIN_LOAD, test: { file: CHAIN_SPEC, name: 'reads an edition’s scope, its scope words and the page its text opens at (0221, 0348, ADR-0178)' } },
  { element: 'knowledge_edition_revisions.outline', awaits: 'S8: clause anchors from the masthead outline' },
  { element: 'knowledge_manifestation_revisions.revision_id', consumer: STORE, test: HEADS },
  { element: 'knowledge_manifestation_revisions.record_id', consumer: STORE, test: HEADS },
  { element: 'knowledge_manifestation_revisions.organization_id', consumer: STORE, test: ISOLATION },
  { element: 'knowledge_manifestation_revisions.edition_id', consumer: STORE, test: CROSS_OWNER },
  { element: 'knowledge_manifestation_revisions.form', awaits: 'S7: link and dataset manifestations of platform sources' },
  { element: 'knowledge_manifestation_revisions.language', consumer: CHAIN_LOAD, test: { file: CHAIN_SPEC, name: 'reads which text an edition holds: the language and the status of its manifestation' } },
  { element: 'knowledge_manifestation_revisions.text_status', consumer: CHAIN_LOAD, test: { file: CHAIN_SPEC, name: 'reads which text an edition holds: the language and the status of its manifestation' } },
  { element: 'knowledge_manifestation_revisions.licence_class', consumer: 'apps/workspace/bff/base-knowledge/office/text-use.ts', test: { file: TEXT_USE_SPEC, name: 'keeps a licensed copy metadata-only until the office states its licence covers AI processing' } },
  { element: 'knowledge_manifestation_revisions.terms', consumer: 'apps/workspace/bff/base-knowledge/office/text-use.ts', test: { file: TEXT_USE_SPEC, name: 'records who stated what and when, keeps what was not restated, and lets the AI statement be withdrawn' } },
  { element: 'knowledge_manifestation_revisions.sha256', awaits: 'S7: captured platform sources, compared on re-fetch' },
  { element: 'knowledge_checks.id', consumer: STORE, test: RESIDUE },
  { element: 'knowledge_checks.organization_id', consumer: STORE, test: RESIDUE },
  { element: 'knowledge_checks.target_id', consumer: STORE, test: RESIDUE },
  { element: 'knowledge_checks.target_type', consumer: STORE, test: RESIDUE },
  { element: 'knowledge_checks.checked_at', consumer: 'apps/workspace/bff/base-knowledge/office/freshness.ts', test: { file: FRESHNESS_SPEC, name: 'holds a standard for a year and a directive for half of one' } },
  { element: 'knowledge_checks.checked_by', consumer: STORE, test: HEADS },
  { element: 'knowledge_checks.result', consumer: 'apps/workspace/bff/base-knowledge/office/freshness.ts', test: { file: FRESHNESS_SPEC, name: 'is overdue when never checked, or when the check found a newer edition' } },
  { element: 'knowledge_checks.note', consumer: STORE, test: HEADS },
  { element: 'knowledge_work_revisions.kind=technical_standard', consumer: TURN, test: NAMED },
  { element: 'knowledge_work_revisions.kind=guideline', consumer: 'apps/workspace/bff/base-knowledge/office/freshness.ts', test: { file: FRESHNESS_SPEC, name: 'holds a standard for a year and a directive for half of one' } },
  { element: 'knowledge_work_revisions.kind=commentary', consumer: TURN, test: { file: TURN_SPEC, name: 'marks a commentary as interpretation only' } },
  { element: 'knowledge_work_revisions.kind=authority_directive', consumer: TURN, test: DIRECTIVE },
  { element: 'knowledge_work_revisions.kind=statute', consumer: TURN, test: NAMED },
  { element: 'knowledge_work_revisions.kind=ordinance', consumer: CHAIN_RESOLVE, test: EVERY_KIND },
  { element: 'knowledge_work_revisions.kind=administrative_regulation', consumer: CHAIN_RESOLVE, test: EVERY_KIND },
  { element: 'knowledge_work_revisions.kind=directive', consumer: CHAIN_RESOLVE, test: EVERY_KIND },
  { element: 'knowledge_work_revisions.kind=intergovernmental_agreement', consumer: CHAIN_RESOLVE, test: EVERY_KIND },
  { element: 'knowledge_work_revisions.kind=model_code', consumer: CHAIN_RESOLVE, test: EVERY_KIND },
  { element: 'knowledge_manifestation_revisions.licence_class=licensed', consumer: 'apps/workspace/bff/base-knowledge/office/text-use.ts', test: { file: TEXT_USE_SPEC, name: 'keeps a licensed copy metadata-only until the office states its licence covers AI processing' } },
  { element: 'knowledge_manifestation_revisions.licence_class=public_open', consumer: 'apps/workspace/bff/base-knowledge/office/text-use.ts', test: { file: TEXT_USE_SPEC, name: 'uses a public copy’s text without any statement' } },
  { element: 'knowledge_manifestation_revisions.licence_class=public_restricted', consumer: 'apps/workspace/bff/base-knowledge/office/text-use.ts', test: { file: TEXT_USE_SPEC, name: 'uses a public copy’s text without any statement' } },
  { element: 'point.office_id', consumer: 'packages/knowledge-layer/src/knowledge_layer/vector_store/scope.py', test: { file: OFFICE_FILTER_SPEC, name: 'test_office_a_never_reads_office_bs_point_in_a_shared_scope' } },
  { element: 'point.licence_class', consumer: 'apps/files/service/src/outside/index.rs', test: { file: INDEX_SPEC, name: 'index_marks_law_and_licence_as_the_readers_filter_them' } },
  { element: 'point.ai_processing_attested', consumer: LICENCE, test: { file: LICENCE_SPEC, name: 'test_the_attestation_counts_only_when_it_is_true' } },
  { element: 'point.quote_max_chars', consumer: LICENCE, test: { file: LICENCE_SPEC, name: 'test_the_mark_fails_closed' } },
  { element: 'point.knowledge_edition_id', consumer: 'apps/files/service/src/outside/index.rs', test: { file: INDEX_SPEC, name: 'index_marks_law_and_licence_as_the_readers_filter_them' } },
  { element: 'knowledge_records.country_id', consumer: RECORD_VISIBILITY, test: LISTING },
  { element: 'knowledge_revisions.change_request_id', consumer: PLATFORM_STORE, test: ROUND_TRIP },
  { element: 'knowledge_manifestation_revisions.corpus_file', consumer: PLATFORM_READ, test: INDEXED },
  { element: 'knowledge_territory_revisions.revision_id', consumer: PLATFORM_READ, test: MA37 },
  { element: 'knowledge_territory_revisions.record_id', consumer: PLATFORM_READ, test: MA37 },
  { element: 'knowledge_territory_revisions.organization_id', consumer: PLATFORM_READ, test: MA37 },
  { element: 'knowledge_territory_revisions.parents', consumer: PLATFORM_TERRITORIES, test: MA37 },
  { element: 'knowledge_territory_revisions.parent_ids', consumer: PLATFORM_RECORDS, test: LEGACY_PARENTS },
  { element: 'knowledge_territory_revisions.kind', awaits: ADDRESS },
  { element: 'knowledge_territory_revisions.name', consumer: CHAIN_TEXT, test: CHAIN_NAMED },
  { element: 'knowledge_territory_revisions.dated_parents', consumer: PLATFORM_RECORDS, test: LEGACY_PARENTS },
  { element: 'knowledge_territory_revisions.coverage_level', consumer: CONTEXT_RESOLVE, test: { file: EDGE_CASES, name: 'id: E02' } },
  { element: 'knowledge_territory_revisions.municipal_law', consumer: CONTEXT_RESOLVE, test: { file: EDGE_CASES, name: 'id: E-core-AT' } },
  { element: 'knowledge_territory_revisions.zone', consumer: 'apps/workspace/bff/base-knowledge/time/repository.ts', test: { file: 'apps/workspace/bff/base-knowledge/time/as-of.spec.ts', name: 'is the nearest zone a record on the chain states, and none without one' } },
  { element: 'knowledge_work_revisions.connects_by', consumer: CONTEXT_RESOLVE, test: { file: EDGE_CASES, name: 'id: E40' } },
  { element: 'knowledge_relation_revisions.revision_id', consumer: CHAIN_LOAD, test: STYRIA_DB },
  { element: 'knowledge_relation_revisions.record_id', consumer: CHAIN_MIGRATION, test: REACHED },
  { element: 'knowledge_relation_revisions.organization_id', consumer: CHAIN_LOAD, test: OFFICE_ROUTE },
  { element: 'knowledge_relation_revisions.relation_type', consumer: CHAIN_RESOLVE, test: DEVIATION },
  { element: 'knowledge_relation_revisions.mode', consumer: CHAIN_TEXT, test: ROUTE_WBTV },
  { element: 'knowledge_relation_revisions.from_id', consumer: CHAIN_RESOLVE, test: ROUTE_WBTV },
  { element: 'knowledge_relation_revisions.from_type', consumer: CHAIN_RESOLVE, test: DEVIATION },
  { element: 'knowledge_relation_revisions.to_id', consumer: CHAIN_RESOLVE, test: CROSS_PACK },
  { element: 'knowledge_relation_revisions.to_type', consumer: CHAIN_RESOLVE, test: CROSS_PACK },
  { element: 'knowledge_relation_revisions.anchors', consumer: CHAIN_RESOLVE, test: DEVIATION },
  { element: 'knowledge_relation_revisions.provision', consumer: CHAIN_TEXT, test: ROUTE_WBTV },
  { element: 'knowledge_relation_revisions.valid_from', consumer: CHAIN_RESOLVE, test: ASOF_VIENNA },
  { element: 'knowledge_relation_revisions.valid_to', consumer: CHAIN_RESOLVE, test: RELATION_GUARDS },
  { element: 'knowledge_relation_revisions.transition', consumer: 'apps/workspace/bff/base-knowledge/context/periods.ts', test: { file: 'apps/workspace/bff/base-knowledge/context/periods.spec.ts', name: 'carries what the relation that started an edition says of pending procedures, on every later day of its run' } },
  { element: 'knowledge_territory_revisions.aliases', awaits: ADDRESS },
  { element: 'knowledge_territory_revisions.valid_from', awaits: TIME },
  { element: 'knowledge_territory_revisions.valid_to', awaits: TIME },
  { element: 'knowledge_authority_revisions.revision_id', consumer: PLATFORM_READ, test: MA37 },
  { element: 'knowledge_authority_revisions.record_id', consumer: PLATFORM_READ, test: MA37 },
  { element: 'knowledge_authority_revisions.organization_id', consumer: PLATFORM_READ, test: MA37 },
  { element: 'knowledge_authority_revisions.name', consumer: PLATFORM_READ, test: MA37 },
  { element: 'knowledge_authority_revisions.competence_territory_ids', consumer: PLATFORM_VALIDATE, test: COMPETENCE_IDS },
  { element: 'knowledge_authority_revisions.seat_territory_id', consumer: PLATFORM_VALIDATE, test: SEAT },
  { element: 'knowledge_authority_revisions.function_codes', awaits: SETUP },
  { element: 'knowledge_authority_revisions.identifiers', awaits: SETUP },
  { element: 'knowledge_change_requests.id', consumer: PLATFORM_STORE, test: ROUND_TRIP },
  { element: 'knowledge_change_requests.title', consumer: PLATFORM_STORE, test: ROUND_TRIP },
  { element: 'knowledge_change_requests.country_id', consumer: PLATFORM_STORE, test: ROUND_TRIP },
  { element: 'knowledge_change_requests.status', consumer: PLATFORM_RELEASE, test: RACE },
  { element: 'knowledge_change_requests.base_release_seq', consumer: PLATFORM_RELEASE, test: RACE },
  { element: 'knowledge_change_requests.created_by', consumer: PLATFORM_STORE, test: ROUND_TRIP },
  { element: 'knowledge_change_requests.created_at', consumer: PLATFORM_STORE, test: ROUND_TRIP },
  { element: 'knowledge_change_requests.submitted_at', consumer: PLATFORM_STORE, test: ROUND_TRIP },
  { element: 'knowledge_change_requests.decided_at', consumer: PLATFORM_RELEASE, test: ROUND_TRIP },
  { element: 'knowledge_change_requests.published_at', consumer: PLATFORM_RELEASE, test: ROUND_TRIP },
  { element: 'knowledge_review_decisions.id', consumer: PLATFORM_STORE, test: ROUND_TRIP },
  { element: 'knowledge_review_decisions.change_request_id', consumer: PLATFORM_STORE, test: ROUND_TRIP },
  { element: 'knowledge_review_decisions.revision_id', consumer: PLATFORM_STORE, test: ROUND_TRIP },
  { element: 'knowledge_review_decisions.claim_path', consumer: PLATFORM_STORE, test: ROUND_TRIP },
  { element: 'knowledge_review_decisions.decision', consumer: PLATFORM_STORE, test: ROUND_TRIP },
  { element: 'knowledge_review_decisions.note', consumer: PLATFORM_STORE, test: ROUND_TRIP },
  { element: 'knowledge_review_decisions.reviewer', consumer: PLATFORM_STORE, test: ROUND_TRIP },
  { element: 'knowledge_review_decisions.decision_source', consumer: PLATFORM_STORE, test: REVIEW_FOUR_EYES },
  { element: 'knowledge_review_decisions.decided_at', consumer: PLATFORM_STORE, test: ROUND_TRIP },
  { element: 'knowledge_review_decisions.source_checked', consumer: PLATFORM_STORE, test: SOURCES_CHECKED },
  { element: 'knowledge_citation_captures.id', consumer: PLATFORM_CAPTURES, test: CAPTURED },
  { element: 'knowledge_citation_captures.change_request_id', consumer: PLATFORM_CAPTURES, test: CAPTURED },
  { element: 'knowledge_citation_captures.basis', consumer: PLATFORM_CAPTURES, test: SOURCES_CHECKED },
  { element: 'knowledge_citation_captures.source_id', consumer: PLATFORM_CAPTURES, test: CAPTURED },
  { element: 'knowledge_citation_captures.source_origin', consumer: PLATFORM_CAPTURES, test: FETCHED_THROUGH },
  { element: 'knowledge_citation_captures.source_revision_id', consumer: PLATFORM_CAPTURES, test: FETCHED_THROUGH },
  { element: 'knowledge_citation_captures.url', consumer: PLATFORM_CAPTURES, test: CAPTURED },
  { element: 'knowledge_citation_captures.final_url', consumer: PLATFORM_CAPTURES, test: CAPTURED },
  { element: 'knowledge_citation_captures.content_type', consumer: PLATFORM_CAPTURES, test: CAPTURED },
  { element: 'knowledge_citation_captures.sha256', consumer: PLATFORM_CAPTURES, test: CAPTURED },
  { element: 'knowledge_citation_captures.byte_size', consumer: PLATFORM_CAPTURES, test: CAPTURED },
  { element: 'knowledge_citation_captures.text', consumer: PLATFORM_CAPTURES, test: QUOTES_CHECKED },
  { element: 'knowledge_citation_captures.note', consumer: PLATFORM_CAPTURES, test: CAPTURED },
  { element: 'knowledge_citation_captures.retrieved_at', consumer: PLATFORM_CAPTURES, test: CAPTURED },
  { element: 'knowledge_citation_captures.created_by', consumer: PLATFORM_CAPTURES, test: CAPTURED },
  { element: 'knowledge_citation_captures.via_client', consumer: PLATFORM_CAPTURES, test: CAPTURED },
  { element: 'knowledge_citation_captures.created_at', consumer: PLATFORM_CAPTURES, test: CAPTURED },
  { element: 'knowledge_approvals.id', consumer: PLATFORM_STORE, test: FOUR_EYES },
  { element: 'knowledge_approvals.change_request_id', consumer: PLATFORM_STORE, test: FOUR_EYES },
  { element: 'knowledge_approvals.approver', consumer: PLATFORM_STORE, test: FOUR_EYES },
  { element: 'knowledge_approvals.role', consumer: PLATFORM_STORE, test: FOUR_EYES },
  { element: 'knowledge_approvals.decision_source', consumer: PLATFORM_STORE, test: FOUR_EYES },
  { element: 'knowledge_approvals.decided_at', consumer: PLATFORM_STORE, test: FOUR_EYES },
  { element: 'knowledge_approvals.override_reason', consumer: PLATFORM_STORE, test: APPROVED_ALONE },
  { element: 'knowledge_change_requests.approval', consumer: PLATFORM_STORE, test: APPROVED_ALONE },
  { element: 'knowledge_change_requests.second_review', consumer: PLATFORM_SERVICE, test: APPROVED_ALONE },
  { element: 'knowledge_change_requests.second_review_by', consumer: PLATFORM_STORE, test: SECOND_REVIEW_KEPT },
  { element: 'knowledge_change_requests.second_review_at', consumer: PLATFORM_STORE, test: APPROVED_ALONE },
  { element: 'knowledge_change_requests.carried_from', consumer: CARRY, test: CARRIED },
  { element: 'knowledge_second_reviews.id', consumer: PLATFORM_STORE, test: EVERY_ROLE },
  { element: 'knowledge_second_reviews.change_request_id', consumer: PLATFORM_STORE, test: EVERY_ROLE },
  { element: 'knowledge_second_reviews.role', consumer: PLATFORM_STORE, test: EVERY_ROLE },
  { element: 'knowledge_second_reviews.decision', consumer: PLATFORM_STORE, test: EVERY_ROLE },
  { element: 'knowledge_second_reviews.reviewer', consumer: PLATFORM_STORE, test: EVERY_ROLE },
  { element: 'knowledge_second_reviews.decision_source', consumer: PLATFORM_STORE, test: EVERY_ROLE },
  { element: 'knowledge_second_reviews.decided_at', consumer: PLATFORM_STORE, test: EVERY_ROLE },
  { element: 'knowledge_source_comparisons.id', consumer: PLATFORM_COMPARISONS, test: COMPARED },
  { element: 'knowledge_source_comparisons.change_request_id', consumer: PLATFORM_COMPARISONS, test: COMPARED },
  { element: 'knowledge_source_comparisons.revision_id', consumer: PLATFORM_COMPARISONS, test: COMPARED },
  { element: 'knowledge_source_comparisons.capture_id', consumer: PLATFORM_COMPARISONS, test: COMPARED },
  { element: 'knowledge_source_comparisons.source_id', consumer: PLATFORM_COMPARISONS, test: COMPARED },
  { element: 'knowledge_source_comparisons.source_revision_id', consumer: PLATFORM_COMPARISONS, test: WITHDRAWN },
  { element: 'knowledge_source_comparisons.url', consumer: PLATFORM_COMPARISONS, test: COMPARED },
  { element: 'knowledge_source_comparisons.sha256', consumer: PLATFORM_COMPARISONS, test: COMPARED },
  { element: 'knowledge_source_comparisons.passages', consumer: PLATFORM_COMPARISONS, test: READ_TWICE },
  { element: 'knowledge_source_comparisons.compared_at', consumer: PLATFORM_COMPARISONS, test: COMPARED },
  { element: 'knowledge_source_comparisons.created_by', consumer: PLATFORM_COMPARISONS, test: COMPARED },
  { element: 'knowledge_source_comparisons.created_at', consumer: PLATFORM_COMPARISONS, test: COMPARED },
  { element: 'knowledge_source_readings.revision_id', consumer: PLATFORM_READINGS, test: READ_TWICE },
  { element: 'knowledge_source_readings.change_request_id', consumer: PLATFORM_READINGS, test: READ_TWICE },
  { element: 'knowledge_source_readings.content_sha256', consumer: PLATFORM_READINGS, test: READ_TWICE },
  { element: 'knowledge_source_readings.verdict', consumer: PLATFORM_READINGS, test: READ_TWICE },
  { element: 'knowledge_source_readings.doubts', consumer: PLATFORM_READINGS, test: READ_TWICE },
  { element: 'knowledge_source_readings.model', consumer: PLATFORM_READINGS, test: READ_TWICE },
  { element: 'knowledge_source_readings.trace_id', consumer: PLATFORM_READINGS, test: READ_TWICE },
  { element: 'knowledge_source_readings.created_by', consumer: PLATFORM_READINGS, test: READ_TWICE },
  { element: 'knowledge_source_readings.read_at', consumer: PLATFORM_READINGS, test: READ_TWICE },
  { element: 'knowledge_release_moves.seq', consumer: PLATFORM_RELEASE, test: ROUND_TRIP },
  { element: 'knowledge_release_moves.record_id', consumer: PLATFORM_RELEASE, test: ROUND_TRIP },
  { element: 'knowledge_release_moves.channel', consumer: PLATFORM_RELEASE, test: ROUND_TRIP },
  { element: 'knowledge_release_moves.action', consumer: PLATFORM_RELEASE, test: ROUND_TRIP },
  { element: 'knowledge_release_moves.from_revision_id', consumer: PLATFORM_RELEASE, test: ROUND_TRIP },
  { element: 'knowledge_release_moves.to_revision_id', consumer: PLATFORM_RELEASE, test: ROUND_TRIP },
  { element: 'knowledge_release_moves.change_request_id', consumer: PLATFORM_RELEASE, test: RACE },
  { element: 'knowledge_release_moves.released_by', consumer: PLATFORM_RELEASE, test: ROUND_TRIP },
  { element: 'knowledge_release_moves.decision_source', consumer: PLATFORM_RELEASE, test: ROUND_TRIP },
  { element: 'knowledge_release_moves.released_at', consumer: PLATFORM_STORE, test: ROUND_TRIP },
  { element: 'knowledge_release_moves.reason', consumer: PLATFORM_RELEASE, test: ROUND_TRIP },
  { element: 'knowledge_index_runs.id', consumer: PLATFORM_INDEXING, test: INDEXED },
  { element: 'knowledge_index_runs.revision_id', consumer: PLATFORM_INDEXING, test: INDEXED },
  { element: 'knowledge_index_runs.corpus_file', consumer: PLATFORM_INDEXING, test: INDEXED },
  { element: 'knowledge_index_runs.change_request_id', consumer: PLATFORM_INDEXING, test: INDEXED },
  { element: 'knowledge_index_runs.state', consumer: PLATFORM_INDEXING, test: INDEXED },
  { element: 'knowledge_index_runs.failure', consumer: PLATFORM_INDEXING, test: INDEX_FAILED },
  { element: 'knowledge_index_runs.handed_at', consumer: PLATFORM_INDEXING, test: INDEXED_ONCE },
  { element: 'knowledge_index_runs.requested_at', consumer: PLATFORM_INDEXING, test: INDEXED },
  { element: 'knowledge_index_runs.updated_at', consumer: PLATFORM_INDEXING, test: INDEXED },
  { element: 'organization_countries.organization_id', consumer: PLATFORM_ENTITLEMENTS, test: LISTING },
  { element: 'organization_countries.country_id', consumer: PLATFORM_ENTITLEMENTS, test: LISTING },
  { element: 'organization_countries.entitled_by', consumer: PLATFORM_ENTITLEMENTS, test: LISTING },
  { element: 'organization_countries.decision_source', consumer: PLATFORM_ENTITLEMENTS, test: LISTING },
  { element: 'organization_countries.entitled_at', consumer: PLATFORM_ENTITLEMENTS, test: LISTING },
  { element: 'knowledge_source_revisions.revision_id', consumer: PLATFORM_SOURCES, test: SOURCE_TESTING },
  { element: 'knowledge_source_revisions.record_id', consumer: PLATFORM_SOURCES, test: SOURCE_TESTING },
  { element: 'knowledge_source_revisions.organization_id', consumer: PLATFORM_RECORDS, test: SOURCE_REVIEWED },
  { element: 'knowledge_source_revisions.title', consumer: PLATFORM_RECORDS, test: SOURCE_REVIEWED },
  { element: 'knowledge_source_revisions.territory_id', consumer: PLATFORM_RECORDS, test: SOURCE_REVIEWED },
  { element: 'knowledge_source_revisions.protocol', consumer: PLATFORM_RECORDS, test: SOURCE_REVIEWED },
  { element: 'knowledge_source_revisions.format', consumer: PLATFORM_RECORDS, test: SOURCE_REVIEWED },
  { element: 'knowledge_source_revisions.hosts', consumer: PLATFORM_SOURCES, test: SOURCE_TESTING },
  { element: 'knowledge_source_revisions.data_flow', consumer: PLATFORM_SOURCES, test: SOURCE_KEY },
  { element: 'knowledge_source_revisions.monitor_kind', consumer: PLATFORM_SOURCES, test: SOURCE_MONITOR },
  { element: 'knowledge_source_revisions.monitor_interval_hours', consumer: PLATFORM_SOURCES, test: SOURCE_MONITOR },
  { element: 'knowledge_source_revisions.licence', consumer: PLATFORM_RECORDS, test: SOURCE_REVIEWED },
  { element: 'knowledge_source_revisions.config', consumer: PLATFORM_SOURCES, test: SOURCE_KC7 },
  { element: 'knowledge_golden_case_revisions.revision_id', consumer: GOLDEN_REPOSITORY, test: GOLDEN_RUN },
  { element: 'knowledge_golden_case_revisions.record_id', consumer: GOLDEN_REPOSITORY, test: GOLDEN_RUN },
  { element: 'knowledge_golden_case_revisions.organization_id', consumer: PLATFORM_RECORDS, test: GOLDEN_TENANT },
  { element: 'knowledge_golden_case_revisions.question', consumer: GOLDEN_REPOSITORY, test: GOLDEN_RUN },
  { element: 'knowledge_golden_case_revisions.language', consumer: GOLDEN_REPOSITORY, test: GOLDEN_RUN },
  { element: 'knowledge_golden_case_revisions.context', consumer: GOLDEN_TURN, test: GOLDEN_RUN },
  { element: 'knowledge_golden_case_revisions.expected', consumer: GOLDEN_SCORE, test: GOLDEN_SCORED },
  { element: 'knowledge_golden_case_revisions.must_not', consumer: GOLDEN_SCORE, test: GOLDEN_SCORED },
  { element: 'knowledge_golden_case_revisions.follow_ups', consumer: GOLDEN_SCORE, test: GOLDEN_TURNS },
  { element: 'knowledge_golden_case_revisions.tags', consumer: GOLDEN_REPOSITORY, test: GOLDEN_RUN },
  { element: 'knowledge_source_credentials.id', consumer: PLATFORM_SOURCES, test: SOURCE_KEY },
  { element: 'knowledge_source_credentials.record_id', consumer: PLATFORM_SOURCES, test: SOURCE_KEY },
  { element: 'knowledge_source_credentials.secret_owner_id', consumer: PLATFORM_SOURCES, test: SOURCE_KEY },
  { element: 'knowledge_source_credentials.secret_backend', consumer: PLATFORM_SOURCES, test: SOURCE_KEY },
  { element: 'knowledge_source_credentials.vault_object_id', consumer: PLATFORM_SOURCES, test: SOURCE_KEY },
  { element: 'knowledge_source_credentials.encrypted_key', consumer: PLATFORM_SOURCES, test: SOURCE_KEY },
  { element: 'knowledge_source_credentials.key_hint', consumer: PLATFORM_SOURCES, test: SOURCE_KEY },
  { element: 'knowledge_source_credentials.set_by', consumer: PLATFORM_SOURCES, test: SOURCE_KEY },
  { element: 'knowledge_source_credentials.decision_source', consumer: PLATFORM_SOURCES, test: SOURCE_KEY },
  { element: 'knowledge_source_credentials.set_at', consumer: PLATFORM_SOURCES, test: SOURCE_KEY },
  { element: 'knowledge_source_monitor_states.record_id', consumer: PLATFORM_MONITOR, test: SOURCE_MONITOR },
  { element: 'knowledge_source_monitor_states.checked_at', consumer: PLATFORM_MONITOR, test: SOURCE_MONITOR },
  { element: 'knowledge_source_monitor_states.ok_at', consumer: PLATFORM_MONITOR, test: SOURCE_MONITOR },
  { element: 'knowledge_source_monitor_states.failure', consumer: PLATFORM_MONITOR, test: SOURCE_MONITOR },
  { element: 'knowledge_source_monitor_states.etag', consumer: PLATFORM_MONITOR, test: SOURCE_MONITOR },
  { element: 'knowledge_source_monitor_states.sha256', consumer: PLATFORM_MONITOR, test: SOURCE_MONITOR },
  { element: 'knowledge_source_monitor_states.version', consumer: PLATFORM_MONITOR, test: SOURCE_MONITOR },
  { element: 'knowledge_source_monitor_states.terms_sha256', consumer: PLATFORM_MONITOR, test: SOURCE_MONITOR },
  { element: 'knowledge_change_requests.origin', consumer: PLATFORM_STORE, test: SOURCE_MONITOR },
  { element: 'knowledge_change_requests.source_record_id', consumer: PLATFORM_STORE, test: SOURCE_MONITOR },
  { element: 'knowledge_change_requests.monitor_finding', consumer: PLATFORM_STORE, test: SOURCE_MONITOR },
]

export const AWAITING_BASELINE: readonly string[] = [
  'knowledge_edition_revisions.outline',
  'knowledge_manifestation_revisions.form',
  'knowledge_manifestation_revisions.sha256',
  'knowledge_territory_revisions.kind',
  'knowledge_territory_revisions.aliases',
  'knowledge_territory_revisions.valid_from',
  'knowledge_territory_revisions.valid_to',
  'knowledge_authority_revisions.function_codes',
  'knowledge_authority_revisions.identifiers',
]
