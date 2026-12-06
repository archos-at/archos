import { apiRoute } from '@/lib/api/handler'
import { readSheetRevision } from '@/lib/documents/sheet-revisions'

type Params = { id: string; versionId: string }

export const GET = apiRoute<Params>(async ({ session, params }) => readSheetRevision(session, params.id, params.versionId), {
  authz: { enforcedBy: 'readSheetRevision -> getAccessibleDocument (read: project:view, the folder visible)' },
})
