import { apiRoute } from '@/lib/api/handler'

export const GET = apiRoute(
  async ({ session }) => ({ userId: session.userId, organizationId: session.organizationId }),
  { authz: { sessionOnly: true, why: 'the caller’s own identity, read from the session itself' } }
)
