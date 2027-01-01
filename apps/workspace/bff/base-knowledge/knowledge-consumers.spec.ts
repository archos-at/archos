// @disk-inputs: ../../evals/base-knowledge/edge_cases.yaml, ../../packages/agent/src/agent/common/licensed_text.py, ../../packages/agent/tests/common/test_licensed_seam.py, ../../packages/knowledge-layer/src/knowledge_layer/vector_store/scope.py, ../../packages/knowledge-layer/tests/test_vector_store_office_filter.py, ../files/service/src/outside/index.rs, ../files/service/src/outside/index/against_stores.rs, bff/agent-api/onboarding-door.integration.spec.ts, bff/agent-api/synthetic-country-door.integration.spec.ts, bff/base-knowledge/chain/chain.integration.spec.ts, bff/base-knowledge/chain/load.ts, bff/base-knowledge/chain/resolve.spec.ts, bff/base-knowledge/chain/resolve.ts, bff/base-knowledge/chain/text.spec.ts, bff/base-knowledge/chain/text.ts, bff/base-knowledge/context/periods.spec.ts, bff/base-knowledge/context/periods.ts, bff/base-knowledge/context/resolve.ts, bff/base-knowledge/golden/golden-run.integration.spec.ts, bff/base-knowledge/golden/repository.ts, bff/base-knowledge/golden/score.spec.ts, bff/base-knowledge/golden/score.ts, bff/base-knowledge/golden/turn.ts, bff/base-knowledge/office/freshness.spec.ts, bff/base-knowledge/office/freshness.ts, bff/base-knowledge/office/service.spec.ts, bff/base-knowledge/office/service.ts, bff/base-knowledge/office/text-use.spec.ts, bff/base-knowledge/office/text-use.ts, bff/base-knowledge/office/turn-block.spec.ts, bff/base-knowledge/office/turn-block.ts, bff/base-knowledge/platform/approve-alone.integration.spec.ts, bff/base-knowledge/platform/captures.ts, bff/base-knowledge/platform/carry.integration.spec.ts, bff/base-knowledge/platform/carry.ts, bff/base-knowledge/platform/comparison-store.ts, bff/base-knowledge/platform/entitlements.ts, bff/base-knowledge/platform/handed-over-approval.integration.spec.ts, bff/base-knowledge/platform/indexing.ts, bff/base-knowledge/platform/monitor.ts, bff/base-knowledge/platform/office-read.ts, bff/base-knowledge/platform/platform.integration.spec.ts, bff/base-knowledge/platform/reading-store.ts, bff/base-knowledge/platform/records.spec.ts, bff/base-knowledge/platform/records.ts, bff/base-knowledge/platform/release.ts, bff/base-knowledge/platform/service.ts, bff/base-knowledge/platform/sources.ts, bff/base-knowledge/platform/store.ts, bff/base-knowledge/platform/territories.ts, bff/base-knowledge/platform/texts.integration.spec.ts, bff/base-knowledge/platform/validate.spec.ts, bff/base-knowledge/platform/validate.ts, bff/base-knowledge/store/repository.integration.spec.ts, bff/base-knowledge/store/repository.ts, bff/base-knowledge/store/visibility.ts, bff/base-knowledge/time/as-of.spec.ts, bff/base-knowledge/time/repository.ts, bff/base-knowledge/time/time.integration.spec.ts, migrations/0211_country_pack.sql
/**
 * @vitest-environment node
 *
 * The element ledger holds (design §3.10, ADR-0163): every column of the base
 * knowledge tables, every behaviour-bearing value and every payload field has a
 * consumer that names it and a test that exists, or says which later part reads
 * it, and that list only shrinks. A column added without a reader fails here.
 */

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { getTableColumns, getTableName, type Table } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import {
  knowledgeChecks,
  knowledgeEditionRevisions,
  knowledgeManifestationRevisions,
  knowledgeRecords,
  knowledgeRevisions,
  knowledgeWorkRevisions,
} from '@/lib/db/schema/knowledge-records'
import {
  knowledgeApprovals,
  knowledgeAuthorityRevisions,
  knowledgeChangeRequests,
  knowledgeCitationCaptures,
  knowledgeIndexRuns,
  knowledgeRelationRevisions,
  knowledgeReleaseMoves,
  knowledgeReviewDecisions,
  knowledgeSecondReviews,
  knowledgeSourceComparisons,
  knowledgeTerritoryRevisions,
  organizationCountries,
} from '@/lib/db/schema/knowledge-platform'
import { knowledgeSourceCredentials, knowledgeSourceMonitorStates, knowledgeSourceRevisions } from '@/lib/db/schema/knowledge-sources'
import { knowledgeGoldenCaseRevisions } from '@/lib/db/schema/knowledge-golden'
import { AWAITING_BASELINE, KNOWLEDGE_CONSUMERS } from './consumers'
import { KNOWLEDGE_VOCABULARIES } from './wire/vocab'

const ROOT = join(process.cwd(), '..', '..')
const TABLES: Table[] = [
  knowledgeRecords,
  knowledgeRevisions,
  knowledgeWorkRevisions,
  knowledgeEditionRevisions,
  knowledgeManifestationRevisions,
  knowledgeChecks,
  knowledgeTerritoryRevisions,
  knowledgeAuthorityRevisions,
  knowledgeRelationRevisions,
  knowledgeChangeRequests,
  knowledgeReviewDecisions,
  knowledgeApprovals,
  knowledgeSecondReviews,
  knowledgeSourceComparisons,
  knowledgeReleaseMoves,
  knowledgeIndexRuns,
  knowledgeCitationCaptures,
  organizationCountries,
  knowledgeSourceRevisions,
  knowledgeSourceCredentials,
  knowledgeSourceMonitorStates,
  knowledgeGoldenCaseRevisions,
]

const BEHAVIOURAL = ['knowledge_work_revisions.kind', 'knowledge_manifestation_revisions.licence_class'] as const

const columns = (): string[] =>
  TABLES.flatMap((table) => Object.values(getTableColumns(table)).map((column) => `${getTableName(table)}.${column.name}`))

const values = (): string[] =>
  BEHAVIOURAL.flatMap((qualified) => KNOWLEDGE_VOCABULARIES[qualified].map((value) => `${qualified}=${value}`))

const read = (path: string): string => readFileSync(join(ROOT, path), 'utf8')

function spellings(element: string): string[] {
  const [qualified, value] = element.split('=')
  if (value) return [value]
  const column = qualified.split('.')[1]
  return [column, column.replace(/_([a-z0-9])/g, (_, letter: string) => letter.toUpperCase())]
}

describe('the base knowledge element ledger', () => {
  it('has an entry for every column and every behaviour-bearing value', () => {
    const listed = new Set(KNOWLEDGE_CONSUMERS.map((entry) => entry.element))
    expect([...columns(), ...values()].filter((element) => !listed.has(element))).toEqual([])
  })

  it('lists every element once', () => {
    const elements = KNOWLEDGE_CONSUMERS.map((entry) => entry.element)
    expect(elements.filter((element, index) => elements.indexOf(element) !== index)).toEqual([])
  })

  it.each(KNOWLEDGE_CONSUMERS.filter((entry) => 'consumer' in entry).map((entry) => [entry.element, entry]))(
    '%s is read where the ledger says, and tested',
    (element, entry) => {
      if (!('consumer' in entry)) return
      expect(existsSync(join(ROOT, entry.consumer)), entry.consumer).toBe(true)
      const consumer = read(entry.consumer).toLowerCase()
      expect(spellings(element).some((spelling) => consumer.includes(spelling.toLowerCase())), `${entry.consumer} names ${element}`).toBe(true)
      expect(existsSync(join(ROOT, entry.test.file)), entry.test.file).toBe(true)
      expect(read(entry.test.file), `${entry.test.file} has the test`).toContain(entry.test.name)
    },
  )

  it('only shrinks the elements nothing reads yet, each with the part that will', () => {
    const awaiting = KNOWLEDGE_CONSUMERS.flatMap((entry) => ('awaits' in entry ? [entry] : []))
    for (const entry of awaiting) expect(entry.awaits.length, entry.element).toBeGreaterThan(10)
    expect(awaiting.map((entry) => entry.element).filter((element) => !AWAITING_BASELINE.includes(element))).toEqual([])
    expect(AWAITING_BASELINE.filter((element) => !awaiting.some((entry) => entry.element === element))).toEqual([])
  })
})
