import { internalApiRoute } from '@/lib/api/handler'
import { reconcileDeclarations } from '@/lib/platform/vector-reconcile'

export const POST = internalApiRoute(
  'VectorReconcile',
  () => reconcileDeclarations(),
  {
    tenancy: {
      crossTenant:
        'every organization that keeps a document is declared again to the file service; the reconciler ' +
        'steps up itself (withPlatformAccess) to list the organizations, and reads each one’s documents ' +
        'under that organization',
    },
  },
)
