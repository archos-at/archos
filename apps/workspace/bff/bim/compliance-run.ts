import 'server-only'
import { contextForPage } from '@/lib/base-knowledge/context/service'
import type { KnowledgeContext } from '@/lib/base-knowledge/context/wire'
import { releasedRequirements } from '@/lib/requirements/released'
import { readComplianceCache, writeComplianceCache, type CachedCompliance } from './compliance-cache'
import {
  loadBimElementsForSchedule,
  loadBimRuleInputs,
  saveBimRuleInputs,
  type BimModelHeader,
} from './repository'
import { askOnlyForCarried, notCarriedBy } from './not-carried'
import { buildStoredRuleInputs, readStoredRuleInputs } from './rule-inputs'
import { basisKey } from './rule-basis'
import { rulesAtSite, type SiteRules } from './site-rules'
import { missingPropertyShoppingList, runBimRules, summarizeBimRules } from './rules'

export async function contextOfModel(header: BimModelHeader, organizationId: string): Promise<KnowledgeContext | null> {
  return header.projectId ? contextForPage(organizationId, header.projectId) : null
}

export async function siteRules(organizationId: string, context: KnowledgeContext | null): Promise<SiteRules & { key: string }> {
  const released = await releasedRequirements(organizationId, context)
  const site = rulesAtSite(context, released)
  return { ...site, key: `${basisKey(site.bases)};${JSON.stringify(released.rulesets)}` }
}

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
  organizationId: string,
  facts: { buildingClass: number | null; mainUse: string | null },
  given?: KnowledgeContext | null
): Promise<CachedCompliance> {
  const site = await siteRules(organizationId, given === undefined ? await contextOfModel(header, organizationId) : given)
  const cached = readComplianceCache(header, facts.buildingClass, facts.mainUse, site.key)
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

  const results = runBimRules(
    loaded.elements,
    {
      ...facts,
      bases: site.bases,
      lengthScale: header.summary?.units.length?.siScale ?? null,
      storeys: storeyFacts(header.summary),
    },
    site.rules
  )
  const compliance = askOnlyForCarried(results, notCarriedBy(header.summary?.header))
  const computed: CachedCompliance = {
    truncated,
    compliance,
    complianceSummary: summarizeBimRules(compliance),
    complianceShoppingList: missingPropertyShoppingList(compliance),
  }
  writeComplianceCache(header, facts.buildingClass, facts.mainUse, site.key, computed)
  return computed
}
