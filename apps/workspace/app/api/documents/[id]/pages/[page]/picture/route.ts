import { BadRequestError } from '@/lib/api/errors'
import { apiRoute, parseQuery } from '@/lib/api/handler'
import { refuseLicensedFileForAgent } from '@/lib/base-knowledge/door-guard'
import { pagePicture } from '@/lib/documents/page-picture'
import { pagePictureParamsSchema, pagePictureQuerySchema } from '@/lib/documents/page-picture-wire'

type Params = { id: string; page: string }

export const GET = apiRoute<Params>(
  async ({ session, params, request }) => {
    const place = pagePictureParamsSchema.safeParse(params)
    if (!place.success) throw new BadRequestError('page must be a whole number from 1')
    const { longSide } = parseQuery(request, pagePictureQuerySchema)
    await refuseLicensedFileForAgent(session, params.id)
    return pagePicture(session, params.id, place.data.page, longSide)
  },
  {
    authz: {
      enforcedBy: 'pagePicture -> getAccessibleDocument (project:view for project documents; org membership for office shelf documents)',
    },
  }
)
