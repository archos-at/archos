import { NextResponse } from 'next/server'
import { z } from 'zod'
import { apiRoute, parseQuery } from '@/lib/api/handler'
import { exportAccessibleComplianceBcf } from '@/lib/bim/model-service'
import { BIM_EXPORT_LIMIT } from '@/lib/limits'

type Params = { id: string }

const paramsSchema = z
  .object({
    modelId: z.guid().optional(),
    model: z.string().trim().min(1).max(255).optional(),
  })
  .refine((value) => Boolean(value.modelId ?? value.model), {
    message: 'modelId or model is required',
  })

export const GET = apiRoute<Params>(
  async ({ session, params, request }) => {
    const input = parseQuery(request, paramsSchema)

    const bcf = await exportAccessibleComplianceBcf(session, params.id, {
      modelId: input.modelId ?? null,
      modelName: input.model ?? null,
    })

    return new NextResponse(new Uint8Array(bcf.bytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${bcf.filename}"`,
        'X-Grid-Bcf-Topics': String(bcf.topics),
        'Cache-Control': 'no-store',
      },
    })
  },
  {
    authz: {
      enforcedBy: 'exportAccessibleComplianceBcf (ifc-models flag + project:view + model tenancy)',
    },
    limits: { rule: BIM_EXPORT_LIMIT },
  }
)
