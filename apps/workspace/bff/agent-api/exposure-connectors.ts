import type { Exposure } from './exposure.config'
import { OFFERED, TURN_ONLY, withheldAs } from './exposure-presets'

export const CONNECTOR_EXPOSURE = {
  'preference-get#connectors': OFFERED,
  'preference-get#connector': OFFERED,
  'preference-get#connector-chat': OFFERED,
  'preference-get#connector-directory': OFFERED,
  'preference-get#connector-tools': {
    needs: TURN_ONLY,
    reason:
      'the person switched their connectors on for our agent in a chat only they read; an outside agent has connectors of its ' +
      'own, and through ours it would reach the person’s services past the consent they gave',
  },
  'preference-change#connector-call': {
    needs: TURN_ONLY,
    agentWrites: 'direct',
    reason:
      'Whether a tool runs or waits is the person’s own setting for it, which the route reads: one they want to be asked about is ' +
      'refused there and becomes a card, so a proposal for every call would ask again for what they allowed. An outside agent has ' +
      'connectors of its own',
  },
  'preference-change#connector-tools-refresh': {
    needs: TURN_ONLY,
    agentWrites: 'direct',
    reason:
      'It goes to the service with the person’s sign-in, which an outside agent never does. It only reads the service’s list of tools again; what the person set for a tool stays, and a new tool starts at its default, so there is nothing to decide',
  },
  'preference-change#connector-sign-out': OFFERED,
  'preference-change#connector-remove': OFFERED,
  'connector-setup-change#add': withheldAs(
    'external-service',
    'connects a server outside the office for which the person takes responsibility; only they can confirm that, in the Connectors window',
  ),
  'connector-setup-change#sign-in': withheldAs(
    'external-service',
    'the service’s own consent page, or an API key: both belong in the person’s browser and never pass through an agent',
  ),
  'connector-setup-change#tool-setting': withheldAs(
    'product-config',
    'whether the agent may use a tool and asks before it does; an agent that set it would loosen its own limits',
  ),
  'connector-setup-change#chat-switch': withheldAs(
    'product-config',
    'which connectors the agent may use in a chat; an agent that turned one back on would loosen its own limits',
  ),
  'organization-settings-get#member-connectors': withheldAs(
    'product-config',
    'whether members may add connectors of their own; a policy a person sets',
  ),
  'control-change#member-connectors': withheldAs('product-config', 'whether members may add connectors of their own; a policy a person sets'),
} as const satisfies Record<string, Exposure>
