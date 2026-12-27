import { apiRoute, parseQuery } from '@/lib/api/handler'
import { answerHelp } from '@/lib/features/help-answers'
import { holderAnywhere, holderInProject } from '@/lib/features/held'
import { helpQuerySchema } from '@/lib/features/help-wire'
import { personLocale } from '@/lib/user-preferences/person-locale'

export const GET = apiRoute(
  async ({ session, request }) => {
    const { projectId, locale, ...asked } = parseQuery(request, helpQuerySchema)
    return answerHelp(await holderAnywhere(session), {
      ...asked,
      project: projectId ? { id: projectId, holder: await holderInProject(session, projectId) } : null,
      locale: locale ?? (await personLocale(session)),
    })
  },
  {
    authz: {
      sessionOnly: true,
      why: 'the product’s own help, written by its developers and free of tenant data; it leaves out what the office has not switched on and what the person may do in none of their projects',
    },
  },
)
