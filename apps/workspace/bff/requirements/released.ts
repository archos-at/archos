import 'server-only'
import type { KnowledgeContext } from '@/lib/base-knowledge/context/wire'
import { readRequirementsInForce } from '@/lib/base-knowledge/store/rulesets'
import { bindingEditionIds, type ReleasedRequirements } from './at-site'

export async function releasedRequirements(organizationId: string, context: KnowledgeContext | null): Promise<ReleasedRequirements> {
  const { rulesets, unreadable, truncated } = await readRequirementsInForce(organizationId, bindingEditionIds(context))
  return { rulesets, complete: !truncated && unreadable.length === 0 }
}
