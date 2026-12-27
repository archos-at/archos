import { z } from 'zod'
import { pageQueryShape } from '@/lib/api/offset-page'

export const issuesOfChatQuerySchema = z.object({
  conversationId: z.string().min(1).max(128).describe('The project chat, from conversation-get `view: list`.'),
  ...pageQueryShape,
})
