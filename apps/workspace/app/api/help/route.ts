import { apiRoute, parseQuery } from '@/lib/api/handler'
import { answerHelp } from '@/lib/features/help-answers'
import { helpQuerySchema } from '@/lib/features/help-wire'

export const GET = apiRoute(async ({ session, request }) => answerHelp(session, parseQuery(request, helpQuerySchema)), {
  authz: {
    sessionOnly: true,
    why: 'the product’s own help, written by its developers and free of tenant data; the session only leaves out what the office has not switched on',
  },
})
