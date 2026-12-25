import { mergeOperations } from '../variants'
import { connectorOperations } from './connectors'
import { MERGED_ROUTES } from './merged-routes'
import { routesNamed } from './route-named'

export const connectorSetupChange = mergeOperations({
  name: 'connector-setup-change',
  domain: 'organization',
  summary: 'What only the person does with a connector: add it, sign in, say what its tools may do, switch it for a chat',
  description:
    'The person’s own acts in the Connectors window and in the chat, which no agent makes for them. `add` connects an MCP ' +
    'server the person takes responsibility for; `sign-in` opens the service’s consent page or takes its API key; ' +
    '`tool-setting` says whether the agent may use a tool and whether it asks first; `chat-switch` turns a connector on or ' +
    'off for one chat.',
  discriminator: 'act',
  variants: routesNamed(connectorOperations, MERGED_ROUTES['connector-setup-change']),
})

export const connectorMergedOperations = [connectorSetupChange] as const
