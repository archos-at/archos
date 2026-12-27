import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { checkPassages } from '@/lib/passage-check/service'
import { passageCheckSchema } from '@/lib/passage-check/wire'

export const POST = apiRoute(async ({ session, request }) => checkPassages(session, await parseJsonBody(request, passageCheckSchema)), {
  authz: {
    enforcedBy: 'checkPassages -> getAccessibleDocument per quote (project:view and folder clearance; org membership for office shelf documents)',
  },
})
