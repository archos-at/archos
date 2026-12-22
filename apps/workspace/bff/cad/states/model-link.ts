import 'server-only'
import { and, eq } from 'drizzle-orm'
import { NotFoundError } from '@/lib/api/errors'
import { getDb } from '@/lib/db'
import type { DbTransaction } from '@/lib/db/executor'
import { cadModels, cadProjectLinks, type CadInstance } from '@/lib/db/schema/cad'
import { withTenant } from '@/lib/db/tenant-context'
import type { CadOwner } from '../live'

export type OpenedModel = Pick<CadInstance, 'projectKey' | 'projectName' | 'projectKind'>

const linkOf = (owner: CadOwner, projectKey: string) =>
  and(eq(cadProjectLinks.organizationId, owner.organizationId), eq(cadProjectLinks.userId, owner.userId), eq(cadProjectLinks.projectKey, projectKey))

/** A shared model has one address for everybody who opens it; a path on one machine says nothing about another's. */
async function newModel(tx: DbTransaction, owner: CadOwner, opened: OpenedModel, projectId: string): Promise<string> {
  const { organizationId } = owner
  const teamworkKey = opened.projectKind === 'teamwork' ? opened.projectKey : null
  const [made] = await tx
    .insert(cadModels)
    .values({ organizationId, projectId, teamworkKey, name: opened.projectName, createdBy: owner.userId })
    .onConflictDoNothing()
    .returning({ id: cadModels.id })
  if (made) return made.id
  const [shared] = await tx
    .select({ id: cadModels.id })
    .from(cadModels)
    .where(and(eq(cadModels.organizationId, organizationId), eq(cadModels.projectId, projectId), eq(cadModels.teamworkKey, opened.projectKey)))
  return shared.id
}

async function chosenModel(tx: DbTransaction, owner: CadOwner, projectId: string, modelId: string): Promise<string> {
  const [chosen] = await tx
    .select({ id: cadModels.id })
    .from(cadModels)
    .where(and(eq(cadModels.organizationId, owner.organizationId), eq(cadModels.projectId, projectId), eq(cadModels.id, modelId)))
  if (!chosen) throw new NotFoundError('This project has no such model.')
  return chosen.id
}

export interface LinkChoice {
  sameModelAs?: string
  /** Left out where nobody was asked: the answer given before stays, and no answer shares nothing. */
  shares?: boolean
}

/** Links what a person has open to the project, as a model of its own unless they say which model it is. */
export async function linkToModel(owner: CadOwner, opened: OpenedModel, projectId: string, { sameModelAs, shares }: LinkChoice = {}): Promise<string> {
  return withTenant(owner, () =>
    getDb().transaction(async (tx) => {
      const [known] = await tx.select().from(cadProjectLinks).where(linkOf(owner, opened.projectKey)).for('update')
      const stays = !sameModelAs && known?.projectId === projectId ? known.modelId : null
      const modelId = stays ?? (sameModelAs ? await chosenModel(tx, owner, projectId, sameModelAs) : await newModel(tx, owner, opened, projectId))
      const answer = shares ?? (known?.projectId === projectId ? known.shares : null)
      if (stays && answer === known?.shares) return stays
      await tx
        .insert(cadProjectLinks)
        .values({ ...owner, projectKey: opened.projectKey, projectId, modelId, shares: answer })
        .onConflictDoUpdate({
          target: [cadProjectLinks.organizationId, cadProjectLinks.userId, cadProjectLinks.projectKey],
          set: { projectId, modelId, shares: answer, linkedAt: new Date() },
        })
      return modelId
    })
  )
}
