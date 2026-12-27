import { eq } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { knowledgeRecords, type KnowledgeProvenance } from '@/lib/db/schema/knowledge-records'
import { withTenant } from '@/lib/db/tenant-context'
import { rulesetColumns } from '../../rulesets/columns'
import { rulesetValuesSchema, type RulesetValuesInput } from '../../wire/ruleset'
import { appendRevision, newRecordId } from '../repository'

export async function insertOfficeRuleset(
  organizationId: string,
  input: RulesetValuesInput,
  { inForce, ...author }: { createdBy: string; provenance: KnowledgeProvenance; inForce: boolean }
): Promise<string> {
  const recordId = newRecordId('ruleset')
  await withTenant({ organizationId }, () =>
    getDb().transaction(async (tx) => {
      await tx.insert(knowledgeRecords).values({ id: recordId, type: 'ruleset', organizationId, createdBy: author.createdBy })
      const revisionId = await appendRevision(
        tx,
        { organizationId, recordId, type: 'ruleset', ...author },
        rulesetColumns(rulesetValuesSchema.parse(input))
      )
      if (inForce) await tx.update(knowledgeRecords).set({ headRevisionId: revisionId }).where(eq(knowledgeRecords.id, recordId))
    })
  )
  return recordId
}
