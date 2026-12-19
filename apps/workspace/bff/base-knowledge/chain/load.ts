import { appliesWhenTableSchema } from '../wire/applies-when'
import { sourceRefsOf } from './source-refs'
import 'server-only'
import { sql, type SQL } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { sqlTextArray } from '@/lib/db/sql-list'
import { withTenant } from '@/lib/db/tenant-context'
import type { RelationAnchor, TerritoryParent } from '@/lib/db/schema/knowledge-platform'
import { TEXT_STATUSES, type BindingMode, type ConnectingFactor, type CoverageLevel, type KnowledgeWorkKind, type RelationEndType, type RelationTransition, type RelationType, type TerritoryKind, type TextStatus } from '../wire/vocab'
import { recordReadable } from '../store/visibility'
import { countryOf, walkSeeds } from './territory-chain'
import { MAX_ROUTE_DEPTH } from './resolve'
import type { GraphEdition, GraphOwner, GraphRelation, GraphTerritory, GraphWork, KnowledgeGraph } from './graph'
import type { BoundEdition, EditionBinding, EditionBindings } from '../context/resolve'
import { interpretedEditions } from '../context/interpretations'

export const MAX_ROWS = 20_000

const MAX_WALK_DEPTH = MAX_ROUTE_DEPTH + 2

const MAX_TERRITORY_DEPTH = 16

export interface LoadedGraph {
  graph: KnowledgeGraph
  truncated: boolean
}

interface TerritoryRow extends Record<string, unknown> {
  id: string
  kind: TerritoryKind
  name: string
  parents: TerritoryParent[]
  valid_from: string | null
  valid_to: string | null
  coverage_level: CoverageLevel | null
  municipal_law: boolean | null
}

interface RelationRow extends Record<string, unknown> {
  id: string
  organization_id: string | null
  relation_type: RelationType
  mode: BindingMode | null
  from_id: string
  from_type: RelationEndType
  to_id: string
  to_type: RelationEndType
  anchors: RelationAnchor[]
  provision: string | null
  source_url: string | null
  valid_from: string | null
  valid_to: string | null
  transition: RelationTransition | null
}

interface WorkRow extends Record<string, unknown> {
  id: string
  organization_id: string | null
  kind: KnowledgeWorkKind
  title: string
  designation: string | null
  issuer: string | null
  identifiers: Record<string, unknown> | null
  territory_ids: string[]
  addressee_territory_ids: string[] | null
  connects_by: ConnectingFactor[] | null
  history_available_from: string | null
}

interface EditionRow extends Record<string, unknown> {
  id: string
  organization_id: string | null
  work_id: string
  label: string
  issued_on: string | null
  in_force_from: string | null
  in_force_to: string | null
  corpus_files: string[] | null
  source_url: string | null
  text_language: string | null
  text_status: string | null
  applies_when: unknown
  scope_terms: string[] | null
  checked_at: string | Date | null
  check_result: string | null
}

const isTextStatus = (value: string | null): value is TextStatus => (TEXT_STATUSES as readonly string[]).includes(value ?? '')

const dateText = (value: unknown): string | null => (value === null || value === undefined ? null : String(value).slice(0, 10))

const firstCitationUrl = sql`kr.provenance -> 'citations' -> 0 ->> 'url'`

const readable = (organizationId: string) => recordReadable('r', organizationId)

async function territoriesOn(organizationId: string, leafId: string): Promise<TerritoryRow[]> {
  return getDb().execute<TerritoryRow>(sql`
    WITH RECURSIVE chain(id, depth) AS (
      SELECT unnest(${sqlTextArray(walkSeeds(leafId))}), 0
      UNION
      SELECT p.id, c.depth + 1
      FROM chain c
      JOIN knowledge_records r ON r.id = c.id AND r.organization_id IS NULL AND r.type = 'territory' AND r.head_revision_id IS NOT NULL
      JOIN knowledge_territory_revisions t ON t.revision_id = r.head_revision_id
      CROSS JOIN LATERAL (
        SELECT d ->> 'id' AS id FROM jsonb_array_elements(t.parents) AS d
      ) p
      WHERE c.depth < ${MAX_TERRITORY_DEPTH}
    )
    SELECT r.id, t.kind, t.name, t.parents, t.valid_from, t.valid_to, t.coverage_level, t.municipal_law
    FROM knowledge_records r JOIN knowledge_territory_revisions t ON t.revision_id = r.head_revision_id
    WHERE r.organization_id IS NULL AND r.type = 'territory' AND r.id IN (SELECT id FROM chain)
      AND ${readable(organizationId)}
    LIMIT ${MAX_ROWS}`)
}

async function relationsTouching(organizationId: string, frontier: readonly string[]): Promise<RelationRow[]> {
  return getDb().execute<RelationRow>(sql`
    SELECT r.id, r.organization_id, x.relation_type, x.mode, x.from_id, x.from_type, x.to_id, x.to_type, x.anchors,
      x.provision, ${firstCitationUrl} AS source_url, x.valid_from, x.valid_to, x.transition
    FROM knowledge_records r JOIN knowledge_relation_revisions x ON x.revision_id = r.head_revision_id
    JOIN knowledge_revisions kr ON kr.revision_id = r.head_revision_id
    WHERE r.type = 'relation' AND ${readable(organizationId)}
      AND (x.from_id = ANY(${sqlTextArray(frontier)})
        OR (x.relation_type IN ('supersedes', 'interprets') AND x.to_id = ANY(${sqlTextArray(frontier)})))
    ORDER BY r.id
    LIMIT ${MAX_ROWS}`)
}

async function worksFor(organizationId: string, chain: readonly string[], named: readonly string[]): Promise<WorkRow[]> {
  return getDb().execute<WorkRow>(sql`
    WITH named_works AS (
      SELECT unnest(${sqlTextArray(named)}) AS id
      UNION
      SELECT e.work_id FROM knowledge_records er JOIN knowledge_edition_revisions e ON e.revision_id = er.head_revision_id
      WHERE er.id = ANY(${sqlTextArray(named)})
    )
    SELECT r.id, r.organization_id, w.kind, w.title, w.identifiers ->> 'designation' AS designation, w.issuer, w.identifiers, w.territory_ids,
      (SELECT array_agg(a ->> 'territoryId') FROM jsonb_array_elements(w.addressees) AS a) AS addressee_territory_ids,
      w.connects_by, w.history_available_from
    FROM knowledge_records r JOIN knowledge_work_revisions w ON w.revision_id = r.head_revision_id
    WHERE r.type = 'work' AND ${readable(organizationId)}
      AND (r.id IN (SELECT id FROM named_works)
        OR (r.organization_id IS NULL AND (w.territory_ids && ${sqlTextArray(chain)}
          OR EXISTS (SELECT 1 FROM jsonb_array_elements(w.addressees) AS a WHERE a ->> 'territoryId' = ANY(${sqlTextArray(chain)})))))
    ORDER BY r.id
    LIMIT ${MAX_ROWS}`)
}

async function editionsOf(organizationId: string, workIds: readonly string[]): Promise<EditionRow[]> {
  return getDb().execute<EditionRow>(sql`
    SELECT r.id, r.organization_id, e.work_id, e.label, e.issued_on, e.in_force_from, e.in_force_to,
      (SELECT array_agg(m.corpus_file ORDER BY m.corpus_file)
         FROM knowledge_records mr JOIN knowledge_manifestation_revisions m ON m.revision_id = mr.head_revision_id
         WHERE mr.organization_id IS NULL AND m.edition_id = r.id AND m.corpus_file IS NOT NULL) AS corpus_files,
      -- The page a platform manifestation of it cites first: where a person opens the text (ADR-0178).
      (SELECT kr.provenance -> 'citations' -> 0 ->> 'url'
         FROM knowledge_records mr JOIN knowledge_manifestation_revisions m ON m.revision_id = mr.head_revision_id
         JOIN knowledge_revisions kr ON kr.revision_id = mr.head_revision_id
         WHERE mr.organization_id IS NULL AND m.edition_id = r.id AND kr.provenance -> 'citations' -> 0 ->> 'url' IS NOT NULL
         ORDER BY mr.id LIMIT 1) AS source_url,
      -- The platform manifestation that holds its text: which language, and whether it is the authentic text.
      (SELECT m.language
         FROM knowledge_records mr JOIN knowledge_manifestation_revisions m ON m.revision_id = mr.head_revision_id
         WHERE mr.organization_id IS NULL AND m.edition_id = r.id ORDER BY mr.id LIMIT 1) AS text_language,
      (SELECT m.text_status
         FROM knowledge_records mr JOIN knowledge_manifestation_revisions m ON m.revision_id = mr.head_revision_id
         WHERE mr.organization_id IS NULL AND m.edition_id = r.id ORDER BY mr.id LIMIT 1) AS text_status,
      e.applies_when, e.scope_terms,
      c.checked_at, c.result AS check_result
    FROM knowledge_records r JOIN knowledge_edition_revisions e ON e.revision_id = r.head_revision_id
    -- The platform's newest check of a platform edition: what its freshness reads (design §4.6).
    LEFT JOIN LATERAL (
      SELECT k.checked_at, k.result FROM knowledge_checks k
      WHERE k.target_id = r.id AND k.organization_id IS NULL AND r.organization_id IS NULL
      ORDER BY k.checked_at DESC LIMIT 1
    ) c ON true
    WHERE r.type = 'edition' AND ${readable(organizationId)} AND e.work_id = ANY(${sqlTextArray(workIds)})
    ORDER BY r.id
    LIMIT ${MAX_ROWS}`)
}

const ownerOf = (organizationId: string | null): GraphOwner => (organizationId === null ? 'platform' : 'office')

function toTerritory(row: TerritoryRow): GraphTerritory {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    parents: row.parents,
    validFrom: dateText(row.valid_from),
    validTo: dateText(row.valid_to),
    coverageLevel: row.coverage_level ?? null,
    municipalLaw: row.municipal_law ?? null,
  }
}

function toRelation(row: RelationRow): GraphRelation {
  return {
    id: row.id,
    owner: ownerOf(row.organization_id),
    relationType: row.relation_type,
    mode: row.mode,
    fromId: row.from_id,
    fromType: row.from_type,
    toId: row.to_id,
    toType: row.to_type,
    anchors: row.anchors,
    provision: row.provision,
    sourceUrl: row.source_url,
    validFrom: dateText(row.valid_from),
    validTo: dateText(row.valid_to),
    transition: row.transition ?? null,
  }
}

function toWork(row: WorkRow): GraphWork {
  return {
    id: row.id,
    owner: ownerOf(row.organization_id),
    kind: row.kind,
    title: row.title,
    designation: row.designation,
    issuer: row.issuer ?? null,
    territoryIds: row.territory_ids,
    addresseeTerritoryIds: (row.addressee_territory_ids ?? []).filter((id): id is string => typeof id === 'string'),
    connectsBy: row.connects_by ?? ['site'],
    sourceRefs: sourceRefsOf(row.identifiers),
    historyAvailableFrom: dateText(row.history_available_from),
  }
}

function toEdition(row: EditionRow): GraphEdition {
  return {
    id: row.id,
    owner: ownerOf(row.organization_id),
    workId: row.work_id,
    label: row.label,
    issuedOn: dateText(row.issued_on),
    inForceFrom: dateText(row.in_force_from),
    inForceTo: dateText(row.in_force_to),
    corpusFiles: row.corpus_files ?? [],
    sourceUrl: row.source_url,
    text: row.text_language && isTextStatus(row.text_status) ? { language: row.text_language, status: row.text_status } : null,
    appliesWhen: row.applies_when ? (appliesWhenTableSchema.safeParse(row.applies_when).data ?? null) : null,
    scopeTerms: row.scope_terms ?? [],
    lastCheck: row.checked_at && row.check_result ? { checkedAt: new Date(row.checked_at).toISOString(), result: row.check_result } : null,
  }
}

interface Walked {
  relations: Map<string, RelationRow>
  works: Map<string, WorkRow>
  editions: Map<string, EditionRow>
  truncated: boolean
}

async function admit(organizationId: string, workRows: readonly WorkRow[], into: Walked): Promise<string[]> {
  into.truncated ||= workRows.length >= MAX_ROWS
  const fresh = workRows.filter((row) => !into.works.has(row.id))
  if (fresh.length === 0) return []
  const editionRows = await editionsOf(organizationId, fresh.map((row) => row.id))
  into.truncated ||= editionRows.length >= MAX_ROWS
  for (const row of fresh) into.works.set(row.id, row)
  for (const row of editionRows) into.editions.set(row.id, row)
  return [...fresh.map((row) => row.id), ...editionRows.map((row) => row.id)]
}

async function walk(organizationId: string, chain: readonly string[]): Promise<Walked> {
  const walked: Walked = { relations: new Map(), works: new Map(), editions: new Map(), truncated: false }
  let frontier = await admit(organizationId, await worksFor(organizationId, chain, []), walked)
  for (let depth = 0; depth < MAX_WALK_DEPTH && frontier.length > 0; depth++) {
    const read = await relationsTouching(organizationId, frontier)
    walked.truncated ||= read.length >= MAX_ROWS
    const relationRows = read.filter((row) => !walked.relations.has(row.id))
    for (const row of relationRows) walked.relations.set(row.id, row)
    const named = [...new Set(relationRows.flatMap((row) => [row.from_id, row.to_id]))].filter(
      (id) => !walked.works.has(id) && !walked.editions.has(id),
    )
    frontier = named.length > 0 ? await admit(organizationId, await worksFor(organizationId, [], named), walked) : []
  }
  return walked
}

const byId = <T extends { id: string }>(rows: Iterable<T>): T[] => [...rows].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))

export async function loadGraph(organizationId: string, leafId: string): Promise<LoadedGraph> {
  return withTenant({ organizationId }, async () => {
    const territoryRows = await territoriesOn(organizationId, leafId)
    const chain = [...new Set([leafId, ...territoryRows.map((row) => row.id)])]
    const walked = await walk(organizationId, chain)
    return {
      truncated: walked.truncated || territoryRows.length >= MAX_ROWS,
      graph: {
        territories: new Map(territoryRows.map((row) => [row.id, toTerritory(row)])),
        works: new Map(byId(walked.works.values()).map((row) => [row.id, toWork(row)])),
        editions: new Map(byId(walked.editions.values()).map((row) => [row.id, toEdition(row)])),
        relations: byId(walked.relations.values()).map(toRelation),
      },
    }
  })
}

interface BindingRow extends Record<string, unknown> {
  edition_id: string
  provision: string | null
  source_url: string | null
  work_id: string | null
  designation: string | null
  title: string | null
  valid_from: string | null
  valid_to: string | null
  territory_ids: string[] | null
  deviations: { provision: string | null; validFrom: string | null; validTo: string | null }[] | null
  transition: RelationTransition | null
}

interface BoundEditionRow extends Record<string, unknown> {
  id: string
  work_id: string
  designation: string | null
  title: string
  label: string
  corpus_files: string[] | null
  day: string | null
}

interface CommentaryEditionRow extends BoundEditionRow {
  interprets_work_id: string
}

interface TerritoryNameRow extends Record<string, unknown> {
  id: string
  name: string
}

async function bindingRows(organizationId: string): Promise<BindingRow[]> {
  return getDb().execute<BindingRow>(sql`
    SELECT x.to_id AS edition_id, x.provision, ${firstCitationUrl} AS source_url, x.valid_from, x.valid_to, x.transition,
      w.work_id, w.designation, w.title, w.territory_ids,
      (SELECT json_agg(json_build_object('provision', d.provision, 'validFrom', d.valid_from, 'validTo', d.valid_to) ORDER BY dr.id)
         FROM knowledge_records dr JOIN knowledge_relation_revisions d ON d.revision_id = dr.head_revision_id
         WHERE dr.type = 'relation' AND ${recordReadable('dr', organizationId)}
           AND d.relation_type = 'deviates_from' AND d.from_id = x.from_id AND d.to_id = x.to_id) AS deviations
    FROM knowledge_records r JOIN knowledge_relation_revisions x ON x.revision_id = r.head_revision_id
    JOIN knowledge_revisions kr ON kr.revision_id = r.head_revision_id
    LEFT JOIN LATERAL (
      SELECT wr.id AS work_id, wv.identifiers ->> 'designation' AS designation, wv.title, wv.territory_ids
      FROM knowledge_records wr JOIN knowledge_work_revisions wv ON wv.revision_id = wr.head_revision_id
      WHERE wr.type = 'work' AND wr.id = CASE WHEN x.from_type = 'work' THEN x.from_id ELSE (
        SELECT fe.work_id FROM knowledge_records fr JOIN knowledge_edition_revisions fe ON fe.revision_id = fr.head_revision_id
        WHERE fr.id = x.from_id) END
      LIMIT 1
    ) w ON true
    WHERE r.type = 'relation' AND ${recordReadable('r', organizationId)}
      AND x.relation_type = 'makes_binding' AND x.to_type = 'edition'
    ORDER BY r.id
    LIMIT ${MAX_ROWS}`)
}

const editionCorpusFiles = sql`(SELECT array_agg(m.corpus_file ORDER BY m.corpus_file)
  FROM knowledge_records mr JOIN knowledge_manifestation_revisions m ON m.revision_id = mr.head_revision_id
  WHERE mr.organization_id IS NULL AND m.edition_id = r.id AND m.corpus_file IS NOT NULL)`

async function commentaryEditions(organizationId: string, bound: readonly string[]): Promise<CommentaryEditionRow[]> {
  const workOfEnd = (id: SQL, type: SQL) => sql`CASE WHEN ${type} = 'work' THEN ${id} ELSE (
    SELECT ee.work_id FROM knowledge_records er JOIN knowledge_edition_revisions ee ON ee.revision_id = er.head_revision_id WHERE er.id = ${id}) END`
  return getDb().execute<CommentaryEditionRow>(sql`
    WITH links AS (
      SELECT DISTINCT ${workOfEnd(sql`x.from_id`, sql`x.from_type`)} AS commentary_work_id, ${workOfEnd(sql`x.to_id`, sql`x.to_type`)} AS interprets_work_id
      FROM knowledge_records lr JOIN knowledge_relation_revisions x ON x.revision_id = lr.head_revision_id
      WHERE lr.type = 'relation' AND ${recordReadable('lr', organizationId)} AND x.relation_type = 'interprets'
    )
    SELECT r.id, e.label, e.work_id, w.identifiers ->> 'designation' AS designation, w.title,
      COALESCE(e.in_force_from, e.issued_on) AS day, ${editionCorpusFiles} AS corpus_files, l.interprets_work_id
    FROM knowledge_records r JOIN knowledge_edition_revisions e ON e.revision_id = r.head_revision_id
    JOIN links l ON l.commentary_work_id = e.work_id
    JOIN knowledge_records wr ON wr.id = e.work_id
    JOIN knowledge_work_revisions w ON w.revision_id = wr.head_revision_id AND w.kind = 'commentary'
    WHERE r.type = 'edition' AND ${recordReadable('r', organizationId)}
      AND l.interprets_work_id IN (
        SELECT be.work_id FROM knowledge_records br JOIN knowledge_edition_revisions be ON be.revision_id = br.head_revision_id
        WHERE br.id = ANY(${sqlTextArray(bound)}))
    ORDER BY r.id
    LIMIT ${MAX_ROWS}`)
}

async function siblingEditions(organizationId: string, bound: readonly string[]): Promise<BoundEditionRow[]> {
  return getDb().execute<BoundEditionRow>(sql`
    SELECT r.id, e.label, e.work_id, w.identifiers ->> 'designation' AS designation, w.title,
      COALESCE(e.in_force_from, e.issued_on) AS day,
      (SELECT array_agg(m.corpus_file ORDER BY m.corpus_file)
         FROM knowledge_records mr JOIN knowledge_manifestation_revisions m ON m.revision_id = mr.head_revision_id
         WHERE mr.organization_id IS NULL AND m.edition_id = r.id AND m.corpus_file IS NOT NULL) AS corpus_files
    FROM knowledge_records r JOIN knowledge_edition_revisions e ON e.revision_id = r.head_revision_id
    JOIN knowledge_records wr ON wr.id = e.work_id
    JOIN knowledge_work_revisions w ON w.revision_id = wr.head_revision_id
    WHERE r.type = 'edition' AND ${recordReadable('r', organizationId)}
      AND e.work_id IN (
        SELECT be.work_id FROM knowledge_records br JOIN knowledge_edition_revisions be ON be.revision_id = br.head_revision_id
        WHERE br.id = ANY(${sqlTextArray(bound)}))
    ORDER BY r.id
    LIMIT ${MAX_ROWS}`)
}

async function territoryNames(organizationId: string, ids: readonly string[]): Promise<TerritoryNameRow[]> {
  return getDb().execute<TerritoryNameRow>(sql`
    SELECT r.id, t.name
    FROM knowledge_records r JOIN knowledge_territory_revisions t ON t.revision_id = r.head_revision_id
    WHERE r.type = 'territory' AND r.organization_id IS NULL AND r.id = ANY(${sqlTextArray(ids)})
      AND ${recordReadable('r', organizationId)}
    LIMIT ${MAX_ROWS}`)
}

const boundEditionOf = (row: BoundEditionRow, interprets: string | null = null): BoundEdition => ({
  id: row.id,
  workId: row.work_id,
  designation: row.designation,
  title: row.title,
  label: row.label,
  corpusFiles: row.corpus_files ?? [],
  interprets,
})

function bindingOf(row: BindingRow, wanted: ReadonlySet<string>): EditionBinding[] {
  const territoryIds = (row.territory_ids ?? []).filter((id) => wanted.has(countryOf(id) ?? ''))
  if (!row.work_id || !row.title || territoryIds.length === 0) return []
  const law = { workId: row.work_id, designation: row.designation, title: row.title, provision: row.provision, sourceUrl: row.source_url }
  const deviations = (row.deviations ?? []).map((deviation) => ({ provision: deviation.provision, validFrom: dateText(deviation.validFrom), validTo: dateText(deviation.validTo) }))
  const transition = row.transition ? { transition: row.transition } : {}
  return [{ editionId: row.edition_id, law, territoryIds, validFrom: dateText(row.valid_from), validTo: dateText(row.valid_to), deviations, ...transition }]
}

export async function loadEditionBindings(organizationId: string, countries: readonly string[]): Promise<EditionBindings> {
  const wanted = new Set(countries)
  return withTenant({ organizationId }, async () => {
    const bindings = (await bindingRows(organizationId)).flatMap((row) => bindingOf(row, wanted))
    if (bindings.length === 0) return { editions: [], bindings: [], territoryNames: new Map() }
    const bound = [...new Set(bindings.map((binding) => binding.editionId))]
    const [editions, commentaries, names] = await Promise.all([
      siblingEditions(organizationId, bound),
      commentaryEditions(organizationId, bound),
      territoryNames(organizationId, [...new Set(bindings.flatMap((binding) => binding.territoryIds))]),
    ])
    const dated = (row: BoundEditionRow) => ({ id: row.id, workId: row.work_id, day: dateText(row.day) })
    const interprets = interpretedEditions(commentaries.map((row) => ({ ...dated(row), interpretsWorkId: row.interprets_work_id })), editions.map(dated))
    const interpreting = commentaries.filter((row) => interprets.has(row.id) && !editions.some((edition) => edition.id === row.id))
    return {
      editions: [...editions.map((row) => boundEditionOf(row, interprets.get(row.id))), ...interpreting.map((row) => boundEditionOf(row, interprets.get(row.id)))],
      bindings,
      territoryNames: new Map(names.map((row) => [row.id, row.name])),
    }
  })
}
