import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { changeToolSetting } from '@/lib/connectors/service'
import { connectorSettingSchema } from '@/lib/connectors/wire'

export const PUT = apiRoute<{ id: string }>(
  async ({ session, params, request }) => ({
    connector: await changeToolSetting(session, params.id, await parseJsonBody(request, connectorSettingSchema), request),
  }),
  { authz: { enforcedBy: 'changeToolSetting (only the person’s own settings)' } },
)
