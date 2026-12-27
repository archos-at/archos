import { apiRoute, parseQuery } from '@/lib/api/handler'
import { listWorks } from '@/lib/base-knowledge/time/works'
import { worksQuerySchema } from '@/lib/base-knowledge/wire/time'

export const GET = apiRoute(
  async ({ session, request }) => listWorks(session, parseQuery(request, worksQuerySchema)),
  {
    authz: {
      sessionOnly: true,
      why: 'any member reads base knowledge; the read is keyed by session.organizationId under withTenant and returns only records the office reads (recordReadable)',
    },
  }
)
