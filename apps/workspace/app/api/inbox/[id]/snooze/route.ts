import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { snoozeSchema } from '@/lib/inbox/inbox-wire'
import { snoozeItem } from '@/lib/inbox/inbox-snooze'
import { unsnoozeItem } from '@/lib/inbox/service'

export const POST = apiRoute<{ id: string }>(
  async ({ session, request, params }) => {
    const { until } = await parseJsonBody(request, snoozeSchema)
    return snoozeItem(session, params.id, until)
  },
  { authz: { enforcedBy: 'snoozeItem (rows are keyed to session.userId)' } }
)

export const DELETE = apiRoute<{ id: string }>(
  async ({ session, params }) => {
    return unsnoozeItem(session, params.id)
  },
  { authz: { enforcedBy: 'unsnoozeItem (rows are keyed to session.userId)' } }
)
