import { apiRoute } from '@/lib/api/handler'
import { downloadInstaller } from '@/lib/file-server/connection-service'
import { DEFAULT_MUTATION_LIMIT } from '@/lib/limits/catalog'

export const GET = apiRoute<{ system: string }>(({ session, params, request }) => downloadInstaller(session, params.system, request.signal), {
  authz: { enforcedBy: 'downloadInstaller (file-server flag + office administrator)' },
  limits: { rule: DEFAULT_MUTATION_LIMIT },
})
