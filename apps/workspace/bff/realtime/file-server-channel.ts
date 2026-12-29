import 'server-only'
import { ForbiddenError } from '@/lib/api/errors'
import { isFileServerEnabled } from '@/lib/authz/feature-flags'
import { fileServerEventSchema, fileServerTopic, parseFileServerChannelId } from '@/lib/file-server/live-events'
import { defineChannel } from './channel'

export const fileServerChannel = defineChannel({
  kind: 'file-server',
  parse: parseFileServerChannelId,
  topics: (_params, organizationId) => [fileServerTopic(organizationId)],
  authorize: async (session) => {
    if (!isFileServerEnabled(session)) throw new ForbiddenError()
  },
  reauthorizeMs: 30_000,
  events: fileServerEventSchema,
})
