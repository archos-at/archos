import 'server-only'
import { readComplianceCache, writeComplianceCache, type CachedCompliance } from './compliance-cache'
import { askOnlyForCarried, notCarriedBy } from './not-carried'
import { missingPropertyShoppingList, summarizeReadings } from './reading-summary'
import { readBimSubjects } from './readings'
import {
  loadBimElementsForSchedule,
  loadBimRuleInputs,
  saveBimRuleInputs,
  type BimModelHeader,
} from './repository'
import { buildStoredRuleInputs, readStoredRuleInputs } from './rule-inputs'

export function storeyFacts(
  summary: BimModelHeader['summary']
): Array<{ name: string; elevation: number | null }> | undefined {
  return summary?.storeys.map((storey) => ({
    name: storey.name ?? '',
    elevation: storey.elevation,
  }))
}

export async function complianceRun(
  header: BimModelHeader,
  organizationId: string
): Promise<CachedCompliance> {
  const cached = readComplianceCache(header)
  if (cached) return cached

  const rawRuleInputs = await loadBimRuleInputs(header.id, organizationId)
  const stored = readStoredRuleInputs(rawRuleInputs)
  const loaded = stored
    ? { elements: stored.elements, truncated: stored.truncated }
    : await loadBimElementsForSchedule(header.id, organizationId)

  if (!stored) {
    await saveBimRuleInputs(
      header.id,
      organizationId,
      buildStoredRuleInputs(loaded.elements, loaded.truncated),
      rawRuleInputs
    )
  }

  const truncated = loaded.truncated || header.summary?.truncatedAt != null

  const results = readBimSubjects(loaded.elements, {
    lengthScale: header.summary?.units.length?.siScale ?? null,
    storeys: storeyFacts(header.summary),
  })
  const compliance = askOnlyForCarried(results, notCarriedBy(header.summary?.header))
  const computed: CachedCompliance = {
    truncated,
    compliance,
    complianceSummary: summarizeReadings(compliance),
    complianceShoppingList: missingPropertyShoppingList(compliance),
  }
  writeComplianceCache(header, computed)
  return computed
}
