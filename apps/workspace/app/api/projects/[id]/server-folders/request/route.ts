import { apiRoute } from '@/lib/api/handler'
import { askForFolder } from '@/lib/file-server/folder-request'

export const POST = apiRoute<{ id: string }>(({ session, params }) => askForFolder(session, params.id), {
  authz: { enforcedBy: 'askForFolder (file-server flag + requireProjectAccess project:view)' },
})
