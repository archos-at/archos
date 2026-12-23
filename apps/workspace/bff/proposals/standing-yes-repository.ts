import 'server-only'
import { and, eq, sql } from 'drizzle-orm'
import type { DecisionFacts } from '@/lib/autonomy/wire'
import { getDb } from '@/lib/db'
import { proposedChanges, type ProposedChangeRow } from '@/lib/db/schema/proposed-changes'
import { withTenant } from '@/lib/db/tenant-context'
import { WORK_WITHOUT_ASKING_SETTING } from '@/lib/organizations/work-without-asking'
import { undecided } from './repository'

interface Claimant {
  organizationId: string
  userId: string
}

/** One statement: whoever switched to asking, or switched it off for the office, before this ran, is obeyed. So is a miss, which switches too. */
export async function claimOnStandingYes({ organizationId, userId }: Claimant, id: string, facts: DecisionFacts, staleBefore: Date): Promise<ProposedChangeRow | null> {
  const stillReports = sql`EXISTS (SELECT 1 FROM user_preferences p WHERE p.workos_user_id = ${userId} AND p.work_mode = 'report')`
  const officeForbids = sql`EXISTS (SELECT 1 FROM organizations o WHERE o.workos_organization_id = ${organizationId} AND o.settings->${WORK_WITHOUT_ASKING_SETTING} = 'false'::jsonb)`
  const [row] = await withTenant({ organizationId, userId }, () =>
    getDb()
      .update(proposedChanges)
      .set({ applyingBy: userId, applyingSince: new Date(), decisionSource: 'mode', decisionFacts: facts })
      .where(and(undecided(organizationId, id, staleBefore), eq(proposedChanges.onBehalfOf, userId), stillReports, sql`NOT ${officeForbids}`))
      .returning()
  )
  return row ?? null
}

/** Why this one waits for the person, on the card they decide it on. */
export async function noteWhyAsked({ organizationId, userId }: Claimant, id: string, facts: DecisionFacts): Promise<void> {
  await withTenant({ organizationId, userId }, () =>
    getDb()
      .update(proposedChanges)
      .set({ decisionFacts: facts })
      .where(
        and(eq(proposedChanges.organizationId, organizationId), eq(proposedChanges.id, id), eq(proposedChanges.onBehalfOf, userId), eq(proposedChanges.status, 'proposed'), sql`${proposedChanges.applyingBy} IS NULL`)
      )
  )
}

export async function noteTakenBack({ organizationId, userId }: Claimant, id: string): Promise<void> {
  await withTenant({ organizationId, userId }, () =>
    getDb()
      .update(proposedChanges)
      .set({ decisionFacts: sql`${proposedChanges.decisionFacts} || '{"takenBack": "by_person"}'::jsonb` })
      .where(and(eq(proposedChanges.organizationId, organizationId), eq(proposedChanges.id, id), eq(proposedChanges.onBehalfOf, userId), eq(proposedChanges.decisionSource, 'mode')))
  )
}
