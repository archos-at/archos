import { ApiError } from '@/lib/api/errors'
import { internalApiRoute } from '@/lib/api/handler'

type Params = { fileName: string }

export const DELETE = internalApiRoute<Params>(
  'base-corpus-delete',
  async () => {
    throw new ApiError(501, 'NOT_BUILT', 'The base corpus is not kept by the web app any more')
  },
  { tenancy: { crossTenant: 'the platform base corpus — reads no tenant rows' } }
)
