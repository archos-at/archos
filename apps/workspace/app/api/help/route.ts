import { apiRoute, parseQuery } from '@/lib/api/handler'
import { answerHelp } from '@/lib/features/help-answers'
import { holderAnywhere } from '@/lib/features/held'
import { helpQuerySchema } from '@/lib/features/help-wire'

export const GET = apiRoute(async ({ session, request }) => answerHelp(await holderAnywhere(session), parseQuery(request, helpQuerySchema)), {
  authz: {
    sessionOnly: true,
    why: 'the product’s own help, written by its developers and free of tenant data; it leaves out what the office has not switched on and what the person may do in none of their projects',
  },
})
