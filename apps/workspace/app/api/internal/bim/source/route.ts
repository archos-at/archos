import { z } from 'zod'
import { BadRequestError } from '@/lib/api/errors'
import { internalApiRoute, parseJsonBody } from '@/lib/api/handler'
import { requirePinnedSession, requireVerifiedContext } from '@/lib/api/internal-envelope'
import { withTenant } from '@/lib/db/tenant-context'
import {
  assertInternalIfcModelsEnabled,
  describeModel,
  getInternalModelSource,
  resolveInternalModel,
} from '@/lib/bim/internal-access'

const requestSchema = z
  .object({
    organizationId: z.string().min(1).max(255),
    projectId: z.guid().optional(),
    modelId: z.guid().optional(),
    modelName: z.string().trim().min(1).max(255).optional(),
  })
  .refine((value) => Boolean(value.projectId || value.modelId), {
    message: 'projectId or modelId is required',
  })

export const POST = internalApiRoute(
  'Internal BIM Source',
  async ({ request }) => {
    const context = requireVerifiedContext(request)
    const body = await parseJsonBody(request, requestSchema)
    if (body.organizationId !== context.organizationId) {
      throw new BadRequestError('organizationId does not match the request context envelope')
    }
    if (body.projectId !== undefined && body.projectId !== context.projectId) {
      throw new BadRequestError('projectId does not match the request context envelope')
    }
    await requirePinnedSession(context)
    return withTenant({ organizationId: context.organizationId, userId: context.userId }, () =>
      modelSource(body)
    )
  },
  {
    tenancy: {
      fromPayload:
        'the signed request-context envelope, whose organization and project the body must name',
    },
  }
)

async function modelSource({
  organizationId,
  projectId,
  modelId,
  modelName,
}: z.infer<typeof requestSchema>) {
  await assertInternalIfcModelsEnabled(organizationId)

  const resolution = await resolveInternalModel({
    organizationId,
    projectId,
    modelId,
    modelName,
  })
  if (!resolution.resolved) return resolution

  const source = await getInternalModelSource(resolution.model, organizationId)
  return {
    resolved: true,
    model: {
      ...describeModel(resolution.model),
      schemaVersion: resolution.model.schemaVersion,
      updatedAt: resolution.model.updatedAt.toISOString(),
    },
    source,
  }
}
