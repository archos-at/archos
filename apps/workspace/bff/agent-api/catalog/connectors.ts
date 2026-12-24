import { z } from 'zod'
import {
  connectorAddSchema,
  connectorAnswerSchema,
  connectorCallSchema,
  connectorChatSwitchSchema,
  connectorDirectoryQuery,
  connectorFindQuery,
  connectorIdParams,
  connectorSettingSchema,
  connectorSignInSchema,
  memberConnectorsSchema,
} from '@/lib/connectors/wire'
import type { AgentOperation, OutsideAnswer } from '../operation'

const connectorParams = z.object({
  id: connectorIdParams.shape.id.describe('The connector’s `id`, from preference-get `view: connectors` or `view: connector-tools`.'),
})

const conversationParams = z.object({ id: z.string().describe('The conversation id, from conversation-get `view: list`.') })

function answerOfService(body: unknown): OutsideAnswer | null {
  const answered = connectorAnswerSchema.omit({ id: true }).safeParse(body)
  if (!answered.success) return null
  const { connector, title, text, failed, cut } = answered.data
  return { from: connector, tool: title, text, failed, cut }
}

export const connectorOperations = [
  {
    name: 'connector-overview-get',
    domain: 'organization',
    summary: 'List the person’s connectors, the outside services they connected',
    description:
      'The caller’s connectors: the MCP servers they added themselves and those the office offers every member. Each ' +
      'has its `id`, `name`, `url`, `status` (whether the caller is signed in), and its `tools` with the caller’s ' +
      '`setting` for each. `paused` is true while the office lets nobody use connectors they added themselves. The ' +
      'person adds one, signs in and sets what a tool may do in the Connectors window; no agent does.',
    method: 'GET',
    path: '/api/connectors',
    feature: 'connectors',
    load: () => import('@/app/api/connectors/route'),
  },
  {
    name: 'connector-get',
    domain: 'organization',
    summary: 'Read one connector with its tools',
    description: 'One of the caller’s connectors by its `id` from `view: connectors`, with every tool and the caller’s `setting` for it.',
    method: 'GET',
    path: '/api/connectors/[id]',
    params: connectorParams,
    feature: 'connectors',
    load: () => import('@/app/api/connectors/[id]/route'),
  },
  {
    name: 'connector-directory-search',
    domain: 'organization',
    summary: 'Search the public services a person could connect to',
    description:
      'Searches the public registry of MCP servers for a service the person does not have yet, ranked by `query`; without one ' +
      'it lists the best known. `domain` is whose service it is, `signIn` whether it takes an API key, and `connectorId` the ' +
      'person’s connector where they have it already. Titles and descriptions are the publishers’ own words. The person adds a ' +
      'service themselves on the Connectors page; no agent does.',
    method: 'GET',
    path: '/api/connectors/directory',
    query: connectorDirectoryQuery,
    feature: 'connectors',
    load: () => import('@/app/api/connectors/directory/route'),
  },
  {
    name: 'connector-add',
    domain: 'organization',
    summary: 'Connect an outside service by its MCP server’s address',
    description:
      'Adds an MCP server for the caller alone, or with `forOffice` for every member, who each sign in themselves. The ' +
      'person confirms that they are responsible for the server and for what is sent there. An address the caller already ' +
      'has is refused, unless `clientId` or `signIn: key` gives another way to sign in: that changes the connector they have ' +
      'and keeps the settings of its tools.',
    method: 'POST',
    path: '/api/connectors',
    body: connectorAddSchema,
    sensitivity: 'access',
    feature: 'connectors',
    load: () => import('@/app/api/connectors/route'),
  },
  {
    name: 'connector-remove',
    domain: 'organization',
    summary: 'Remove a connector with its sign-in and its tool settings',
    description:
      'Removes one of the caller’s own connectors for good, with the stored sign-in and the settings of its tools. One the ' +
      'office offers goes for every member and needs org:settings:manage.',
    method: 'DELETE',
    path: '/api/connectors/[id]',
    params: connectorParams,
    feature: 'connectors',
    load: () => import('@/app/api/connectors/[id]/route'),
  },
  {
    name: 'connector-sign-in',
    domain: 'organization',
    summary: 'Sign in to a connector’s service',
    description:
      'Starts the caller’s sign-in to the service: answers the address of its consent page, or stores the API key where the ' +
      'service takes one.',
    method: 'POST',
    path: '/api/connectors/[id]/sign-in',
    params: connectorParams,
    body: connectorSignInSchema,
    feature: 'connectors',
    load: () => import('@/app/api/connectors/[id]/sign-in/route'),
  },
  {
    name: 'connector-sign-out',
    domain: 'organization',
    summary: 'Sign out of a connector’s service',
    description: 'Forgets the caller’s sign-in to the service. The connector and the settings of its tools stay; signing in again is the person’s act.',
    method: 'DELETE',
    path: '/api/connectors/[id]/sign-in',
    params: connectorParams,
    feature: 'connectors',
    load: () => import('@/app/api/connectors/[id]/sign-in/route'),
  },
  {
    name: 'connector-tools-refresh',
    domain: 'organization',
    summary: 'Read a connector’s tools from the service again',
    description: 'Asks the service which tools it has now and answers the connector with them. The caller’s settings stay as they are.',
    method: 'POST',
    path: '/api/connectors/[id]/tools',
    params: connectorParams,
    idempotent: true,
    feature: 'connectors',
    load: () => import('@/app/api/connectors/[id]/tools/route'),
  },
  {
    name: 'connector-setting-set',
    domain: 'organization',
    summary: 'Set whether the agent may use a connector’s tools, and whether it asks first',
    description: 'Sets for the caller whether named tools of a connector run without asking, wait for their yes, or stay hidden from the agent.',
    method: 'PUT',
    path: '/api/connectors/[id]/settings',
    params: connectorParams,
    body: connectorSettingSchema,
    sensitivity: 'control',
    feature: 'connectors',
    load: () => import('@/app/api/connectors/[id]/settings/route'),
  },
  {
    name: 'connector-tool-find',
    domain: 'organization',
    summary: 'Find a tool of the person’s connectors for what the question needs',
    description:
      'Searches the tools of the connectors this chat may use, ranked by `query`; without one it lists them. Each comes with ' +
      'the connector’s `id`, the `tool` name and the `inputSchema` a call has to fit; `waitsForPerson` says that the ' +
      'person is asked before it runs. `unavailable` names the person’s connectors this chat cannot use now, and why.',
    method: 'GET',
    path: '/api/connectors/tools',
    query: connectorFindQuery,
    feature: 'connectors',
    load: () => import('@/app/api/connectors/tools/route'),
  },
  {
    name: 'connector-call',
    domain: 'organization',
    summary: 'Use a tool of one of the person’s connectors',
    description:
      'Runs one tool of a connector with the `arguments` its `inputSchema` asks for and answers what the service said. Where ' +
      'the person wants to be asked first, they are asked, and the answer comes once they decided.',
    method: 'POST',
    path: '/api/connectors/[id]/call',
    params: connectorParams,
    body: connectorCallSchema,
    outsideFields: ['arguments'],
    outsideAnswer: answerOfService,
    feature: 'connectors',
    load: () => import('@/app/api/connectors/[id]/call/route'),
  },
  {
    name: 'connector-chat-get',
    domain: 'organization',
    summary: 'Read which connectors one chat may use',
    description: 'The caller’s connectors with `on`: whether the agent may use each in this chat (`id`, a conversation id). The person switches them in the chat.',
    method: 'GET',
    path: '/api/conversations/[id]/connectors',
    params: conversationParams,
    feature: 'connectors',
    load: () => import('@/app/api/conversations/[id]/connectors/route'),
  },
  {
    name: 'connector-chat-set',
    domain: 'organization',
    summary: 'Switch a connector on or off for one chat',
    description: 'Switches one of the caller’s connectors on or off for one chat (`id`, a conversation id).',
    method: 'PUT',
    path: '/api/conversations/[id]/connectors',
    params: conversationParams,
    body: connectorChatSwitchSchema,
    sensitivity: 'control',
    feature: 'connectors',
    load: () => import('@/app/api/conversations/[id]/connectors/route'),
  },
  {
    name: 'organization-member-connectors-get',
    domain: 'organization',
    summary: 'Read whether members may add connectors of their own',
    description:
      'Whether the office lets its members add and use connectors of their own, beside those it offers everyone. Any ' +
      'member may read. Change with control-change `act: member-connectors`.',
    method: 'GET',
    path: '/api/organization/connectors',
    feature: 'connectors',
    load: () => import('@/app/api/organization/connectors/route'),
  },
  {
    name: 'organization-member-connectors-set',
    domain: 'organization',
    summary: 'Let members add connectors of their own, or stop it',
    description:
      'Switches whether members may add and use connectors of their own. Off, the ones they added pause and those the ' +
      'office offers go on. Needs org:settings:manage. Read the current choice with organization-settings-get ' +
      '`view: member-connectors`.',
    method: 'PUT',
    path: '/api/organization/connectors',
    body: memberConnectorsSchema,
    sensitivity: 'control',
    feature: 'connectors',
    load: () => import('@/app/api/organization/connectors/route'),
  },
] as const satisfies readonly AgentOperation[]
