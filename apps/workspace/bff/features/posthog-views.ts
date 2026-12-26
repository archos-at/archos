import { featuresCopy } from '@/i18n/namespaces/features'
import { translatorFor } from '@/i18n/namespace'
import type { NarrowedUse } from './feature'
import { areaOf, featureOf, FEATURE_IDS, lineageOf, parentOf, type FeatureId } from './map'
import { NOT_A_USE, NOT_A_VISIT, TOOLS_OF_NO_FEATURE } from './not-a-feature'

type Pair = readonly [name: string, feature: FeatureId]

const HEADER = '-- Generated from apps/workspace/bff/features by its posthog-views.spec.ts (task generate). Do not edit.\n'

const PATH = "JSONExtractString(e.properties, '$pathname')"
const ROUTE = `replaceRegexpAll(trimRight(${PATH}, '/'), '/[0-9a-zA-Z_-]{20,}', '/[id]')`
const CLICK = `extract(e.elements_chain, 'attr__data-attr="([a-z0-9-]+)"')`
const COMMON = `        e.timestamp AS timestamp,
        multiIf(
            JSONExtractString(e.properties, 'door') IN ('mcp', 'a2a'), 'outside_agent',
            JSONExtractString(e.properties, 'author_kind') NOT IN ('', 'person'), 'agent',
            e.distinct_id LIKE 'organization:%' OR e.distinct_id = 'system', 'system',
            'person'
        ) AS actor,
        if(actor = 'person', e.distinct_id, NULL) AS person,
        multiIf(
            ${PATH} LIKE '/app/projects/%' OR JSONExtractString(e.properties, 'project_id') != '', 'project',
            ${PATH} LIKE '/app/personal%' OR ${PATH} IN ('/app/memory', '/app/profile'), 'me',
            'office'
        ) AS place,
        e.organization_id AS organization_id,
        e.session_id AS session_id`

const quote = (value: string): string => `'${value.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`
const list = (values: Iterable<string>): string => [...values].map(quote).join(', ')
const sorted = (values: Iterable<string>): string[] => [...new Set(values)].sort()
const template = (route: string): string => route.replace(/\/\[\[\.\.\.[^\]]+\]\]$/, '').replace(/\[[^\]]+\]/g, '[id]')

const listed = (key: 'visits' | 'clicks' | 'agentTools'): Pair[] =>
  FEATURE_IDS.flatMap((id) => (featureOf(id)[key] ?? []).map((name): Pair => [name, id]))

const USES = FEATURE_IDS.flatMap((id) => (featureOf(id).uses ?? []).map((use) => ({ use, id })))
const PLAIN = USES.flatMap(({ use, id }): Pair[] => (typeof use === 'string' ? [[use, id]] : []))
const NARROWED = USES.flatMap(({ use, id }) => (typeof use === 'string' ? [] : [{ use, id }]))
const USED_EVENTS = sorted([...PLAIN.map(([event]) => event), ...NARROWED.map(({ use }) => use.event)])
const PARTS = FEATURE_IDS.filter((id) => parentOf(id))

const wholeOf = (id: FeatureId): FeatureId => lineageOf(id).at(-1) ?? id

const transform = (value: string, pairs: readonly Pair[], otherwise = 'NULL'): string =>
  `transform(${value}, [${list(pairs.map(([name]) => name))}], [${list(pairs.map(([, id]) => id))}], ${otherwise})`

const multiIf = (branches: readonly (readonly [string, string])[], indent: string, otherwise: string): string =>
  `multiIf(\n${branches.map(([condition, feature]) => `${indent}    ${condition}, ${quote(feature)}`).join(',\n')},\n${indent}    ${otherwise}\n${indent})`

function condition({ event, where }: NarrowedUse): string {
  const narrowed = Object.entries(where).map(
    ([property, values]) => `JSONExtractString(e.properties, ${quote(property)}) IN (${list(values.map((value) => value ?? ''))})`,
  )
  return [`e.event = ${quote(event)}`, ...narrowed].join(' AND ')
}

const branch = (part: string, depth: string, signal: string, where: string): string => `    SELECT
        ${part} AS part,
        ${transform('part', PARTS.map((id): Pair => [id, wholeOf(id)]), 'part')} AS feature,
        '${depth}' AS depth,
        ${signal} AS signal,
${COMMON}
    FROM customer_events AS e
    WHERE ${where}
`

export function featureEvents(): string {
  const use = multiIf(NARROWED.map(({ use, id }) => [condition(use), id] as const), '        ', transform('e.event', PLAIN))
  const visits = listed('visits').map(([route, id]): Pair => [template(route), id])
  return `${HEADER}-- One row per use (an action, a labelled click) or visit (a pageview) of a feature, by customer offices.
-- \`part\` is the exact entry of the map, \`feature\` the whole it is a part of; they differ only for a part.
-- No lambda and no person_id, so a time filter on the view narrows the scan.
SELECT * FROM (
${[
  branch(use, 'use', 'e.event', `e.event IN (${list(USED_EVENTS)})`),
  branch(transform(ROUTE, visits), 'visit', PATH, "e.event = '$pageview'"),
  branch(transform(CLICK, listed('clicks')), 'click', CLICK, "e.event = '$autocapture'"),
].join('    UNION ALL\n')})
WHERE feature IS NOT NULL
`
}

export function featureCatalog(): string {
  const t = translatorFor(featuresCopy, 'de')
  const rows = FEATURE_IDS.filter((id) => !parentOf(id)).map((id, index) => {
    const entries = FEATURE_IDS.filter((each) => wholeOf(each) === id).map(featureOf)
    const signals = [
      entries.some((entry) => entry.uses || entry.clicks),
      entries.some((entry) => entry.visits),
      entries.some((entry) => entry.agentTools),
    ]
    const cells = [index + 1, ...[id, t(`areas.${areaOf(id)}`), t(`names.${id}`)].map(quote), ...signals, quote(featureOf(id).gap ?? '')]
    return `        tuple(${cells.join(', ')})`
  })
  return `${HEADER}-- One row per feature of the map, measured or not, in its order. A part is counted in its feature.
SELECT
    tupleElement(t, 1) AS position,
    tupleElement(t, 2) AS feature,
    tupleElement(t, 3) AS area,
    tupleElement(t, 4) AS label,
    tupleElement(t, 5) AS has_use_signal,
    tupleElement(t, 6) AS has_visit_signal,
    tupleElement(t, 7) AS has_agent_signal,
    nullIf(tupleElement(t, 8), '') AS gap
FROM (SELECT arrayJoin([
${rows.join(',\n')}
    ]) AS t)
`
}

export function agentToolEvents(): string {
  const tools = listed('agentTools').map(([tool, id]) => [`tool = ${quote(tool)}`, wholeOf(id)] as const)
  return `${HEADER}-- One row per tool the in-product agent called, from Langfuse's TOOL observations.
-- The office comes from the trace's org: tag (prod_events); a trace without one keeps no office.
SELECT
    e.timestamp AS timestamp,
    JSONExtractString(e.properties, 'langfuse_observation_name') AS tool,
    ${multiIf(tools, '    ', 'NULL')} AS feature,
    JSONExtractString(e.properties, 'langfuse_user_id') AS langfuse_user_id,
    JSONExtractString(e.properties, 'langfuse_trace_id') AS trace_id,
    e.organization_id AS organization_id
FROM customer_events AS e
WHERE e.event = 'langfuse observation' AND JSONExtractString(e.properties, 'langfuse_type') = 'TOOL'
`
}

export function unmapped(): string {
  const events = sorted([...USED_EVENTS, ...Object.keys(NOT_A_USE)])
  const routes = sorted([...listed('visits').map(([route]) => route), ...Object.keys(NOT_A_VISIT)].map(template))
  const tools = sorted(Object.keys(TOOLS_OF_NO_FEATURE))
  return `${HEADER}-- Tile 8, "Nicht zugeordnet": events, app pages and agent tools of the last 30 days the feature map
-- does not place. Each row is a line to add to apps/workspace/bff/features.
SELECT * FROM (
SELECT 'Event' AS \`Art\`, e.event AS \`Name\`, count() AS \`Anzahl\`, uniq(e.distinct_id) AS \`Ids\`
FROM customer_events AS e
WHERE e.timestamp > now() - INTERVAL 30 DAY AND NOT startsWith(e.event, '$')
    AND NOT startsWith(e.event, 'langfuse ')
    AND NOT startsWith(e.event, 'survey ')
    AND e.event NOT IN (${list(events)})
GROUP BY e.event
UNION ALL
SELECT 'Seite', p.route, count(), uniq(p.distinct_id)
FROM (SELECT ${ROUTE} AS route, e.distinct_id AS distinct_id FROM customer_events AS e
      WHERE e.timestamp > now() - INTERVAL 30 DAY AND e.event = '$pageview') AS p
WHERE startsWith(p.route, '/app') AND p.route NOT IN (${list(routes)})
GROUP BY p.route
UNION ALL
SELECT 'Werkzeug', t.tool, count(), uniq(t.langfuse_user_id)
FROM agent_tool_events AS t
WHERE t.timestamp > now() - INTERVAL 30 DAY AND t.feature IS NULL AND t.tool NOT IN (${list(tools)})
GROUP BY t.tool
)
ORDER BY \`Anzahl\` DESC
LIMIT 5000
`
}
