import { apiRoute } from '@/lib/api/handler'
import { renderRunFile } from '@/lib/documents/run-file-rendition'

type Params = { id: string }

export const GET = apiRoute<Params>(async ({ session, params }) => renderRunFile(session, params.id), {
  authz: {
    sessionOnly: true,
    why:
      'reads only a file under the caller’s own upload home (session.userId) whose link is still live, as a script-run staged it ' +
      'for that person; nothing of the office is read',
  },
})
