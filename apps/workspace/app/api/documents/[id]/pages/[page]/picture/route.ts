import { BadRequestError, NotFoundError } from '@/lib/api/errors'
import { apiRoute, parseQuery } from '@/lib/api/handler'
import { refuseLicensedFileForAgent } from '@/lib/base-knowledge/door-guard'
import { basePagePicture, storedPagePicture } from '@/lib/documents/page-picture'
import { pagePictureParamsSchema, pagePictureQuerySchema } from '@/lib/documents/page-picture-wire'

type Params = { id: string; page: string }

export const GET = apiRoute<Params>(
  async ({ session, params, request }) => {
    const place = pagePictureParamsSchema.safeParse(params)
    if (!place.success) throw new BadRequestError('page must be a whole number from 1')
    const { longSide } = parseQuery(request, pagePictureQuerySchema)
    try {
      await refuseLicensedFileForAgent(session, params.id)
      return await storedPagePicture(session, params.id, place.data.page, longSide)
    } catch (error) {
      if (!(error instanceof NotFoundError)) throw error
      const base = await basePagePicture(session.organizationId, params.id, place.data.page, longSide)
      if (!base) throw error
      return base
    }
  },
  {
    authz: {
      enforcedBy: 'storedPagePicture -> getAccessibleDocument (project:view for project documents; org membership for office shelf documents); basePagePicture -> releasedCorpusDocument (base knowledge released to the office’s countries)',
    },
  }
)
