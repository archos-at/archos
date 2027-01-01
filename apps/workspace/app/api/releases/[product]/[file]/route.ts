import { clientOf } from '@/lib/api/client-address'
import { publicApiRoute } from '@/lib/api/handler'
import { RELEASE_CLIENT_LIMIT } from '@/lib/limits/catalog'
import { enforceLimit } from '@/lib/limits/enforce'
import { unlinkableClient } from '@/lib/limits/subject'
import { releaseDownload } from '@/lib/release-downloads/serve'

type Params = { product: string; file: string }

export const GET = publicApiRoute<Params>(
  async ({ request, params }) => {
    await enforceLimit(RELEASE_CLIENT_LIMIT, unlinkableClient(clientOf(request)))
    return releaseDownload(params.product, params.file, { signal: request.signal, range: request.headers.get('range') })
  },
  {
    why:
      'Installers, connectors and file servers fetch without a session, as they did from a public release page. The route ' +
      'serves only the signed release of our own programs and the files it names by exactly that name, and only while ' +
      'RELEASE_SOURCE_TOKEN says the origin is private. Nothing of an organization is behind it.',
  }
)
