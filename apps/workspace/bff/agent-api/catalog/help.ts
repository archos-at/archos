import { helpQuerySchema } from '@/lib/features/help-wire'
import type { AgentOperation } from '../operation'

export const helpOperations = [
  {
    name: 'help-get',
    domain: 'organization',
    summary: 'Read how something is done in the app, or what the product can do',
    description:
      'The pages members read under Help, one for each feature and use case their office has. Without `page` it lists them as ' +
      '`pages`, each with its `page`, one-sentence summary and `href`; `query` keeps those that mention every word. With `page`, ' +
      '`read` is that page: when it helps, the steps with the names of the controls as the app shows them, `ask`, a message ' +
      'that gets it done in the chat, and `opens`, where it stands in the app. Read a page before telling the person how ' +
      'something is done, and link its `href`.',
    method: 'GET',
    path: '/api/help',
    query: helpQuerySchema,
    load: () => import('@/app/api/help/route'),
  },
] as const satisfies readonly AgentOperation[]
