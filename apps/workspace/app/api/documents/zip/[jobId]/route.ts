import { apiRoute } from '@/lib/api/handler'
import { readZipDownload } from '@/lib/documents/zip-archive/service'

type Params = { jobId: string }

export const GET = apiRoute<Params>(async ({ session, params }) => readZipDownload(session, params.jobId), {
  authz: { enforcedBy: 'readZipDownload: only the member who asked for the ZIP, in their own organization, reads its state and link' },
})
