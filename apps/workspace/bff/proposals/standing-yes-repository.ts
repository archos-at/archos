import 'server-only'
import { and, eq, sql } from 'drizzle-orm'
import type { DecisionFacts, StoredCall, TakenBack } from '@/lib/autonomy/wire'
import { getDb } from '@/lib/db'
import { proposedChanges, type ProposedChangeRow } from '@/lib/db/schema/proposed-changes'
import { withTenant } from '@/lib/db/tenant-context'
import { WORK_WITHOUT_ASKING_SETTING } from '@/lib/organizations/work-without-asking'
import { undecided } from './repository'

interface Claimant {
  organizationId: string
  userId: string
}

/** One statement: whoever switched to asking, or switched it off for the office, before this ran, is obeyed. */
export async function claimOnStandingYes({ organizationId, userId }: Claimant, id: string, facts: DecisionFacts, staleBefore: Date): Promise<ProposedChangeRow | null> {
  const stillReports = sql`EXISTS (SELECT 1 FROM work_modes m WHERE m.organization_id = ${organizationId} AND m.user_id = ${userId} AND m.mode = 'report')`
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

const takenBackBy = (by: TakenBack) => sql`${proposedChanges.decisionFacts} || ${JSON.stringify({ takenBack: by })}::jsonb`

/** The way back of a change that ran on the standing yes, handed out once. */
export async function claimWayBack({ organizationId, userId }: Claimant, id: string): Promise<StoredCall | null> {
  const [row] = await withTenant({ organizationId, userId }, () =>
    getDb()
      .update(proposedChanges)
      .set({ decisionFacts: takenBackBy('by_person') })
      .where(
        and(
          eq(proposedChanges.organizationId, organizationId),
          eq(proposedChanges.id, id),
          eq(proposedChanges.onBehalfOf, userId),
          eq(proposedChanges.decisionSource, 'mode'),
          eq(proposedChanges.status, 'applied'),
          sql`${proposedChanges.decisionFacts}->'wayBack' IS NOT NULL`,
          sql`COALESCE(${proposedChanges.decisionFacts}->>'takenBack', 'failed') = 'failed'`
        )
      )
      .returning({ facts: proposedChanges.decisionFacts })
  )
  return row?.facts?.wayBack ?? null
}

export async function returnWayBack({ organizationId, userId }: Claimant, id: string): Promise<void> {
  await withTenant({ organizationId, userId }, () =>
    getDb()
      .update(proposedChanges)
      .set({ decisionFacts: sql`${proposedChanges.decisionFacts} - 'takenBack'` })
      .where(and(eq(proposedChanges.organizationId, organizationId), eq(proposedChanges.id, id), eq(proposedChanges.onBehalfOf, userId), eq(proposedChanges.decisionSource, 'mode')))
  )
}
