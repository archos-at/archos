import type { Exposure, Needs, WithheldCategory } from './exposure.config'

export const withheldAs = (category: WithheldCategory, reason: string) => ({ withheld: { category, reason } }) as const satisfies Exposure

export const OFFERED = {} as const satisfies Exposure

export const TURN_ONLY = { turn: 'only' } as const satisfies Needs

export const NO_TURN = { turn: 'never' } as const satisfies Needs

export const SENSITIVE = {
  reason:
    'its `sensitivity` widens access, touches a secret or turns a control down: an agent sees it only under the earned grant ' +
    '(the organization’s opt-in and the step-up scope on a person’s token), which a turn never holds, and it runs only on the ' +
    'person’s own yes, never on a card an agent worded',
} as const satisfies Exposure

export const DECISION = {
  needs: NO_TURN,
  reason:
    'the person decides a proposal, or undoes a change, on its own card: a card cannot decide a card, so no turn is offered it, ' +
    'and on a person’s token it runs only on their own yes',
} as const satisfies Exposure

export const ASK = {
  needs: NO_TURN,
  reason:
    'how another agent consults the workspace’s agent; no turn asks, in a conversation or without one (ADR-0124, the recursion lock)',
} as const satisfies Exposure

export const HELD_MAIL = {
  office: false,
  reason:
    'held mail is unconfirmed third-party content nobody has filed yet, and a mail can carry instructions aimed at whoever reads it: ' +
    'no agent reads it on a person’s token or a turn, ours or an outside one; every agent reads it once a person filed it into the project',
} as const satisfies Exposure

export const APP_ONLY = {
  office: false,
  app: true,
  reason:
    'pressed by the person on the agent’s card inside their own assistant (an MCP App); listed with `visibility: ["app"]`, so ' +
    'the host keeps it from the model, and it runs the catalog operation it names through that operation’s route',
} as const satisfies Exposure

export const DOOR_READ_AS_TOOL =
  'Every agent reads this through the door alike; our agent’s client serves it as a named tool that hands the answer’s ' +
  'structured sources and records to its citations and its chat (one-client step 4)'

export const DOOR_READ_WITH_LICENSED_TEXT =
  DOOR_READ_AS_TOOL +
  '. A licensed passage’s text (ADR-0164) reaches only a call whose turn credential carries the signed turn decision ' +
  'that allows it, under the same quote cap; every other call gets the withheld note'

export const NATIVE_READ = 'The agent reads with this native tool itself; the door offers it to outside agents'
export const MEMORY =
  'The agent keeps a note directly, as the person and with their permission: the person asked it to remember, or the turn established it, ' +
  'and a proposal would lose it; the route records the conversation it came from and keeps a restricted one in its project'
export const MEMORY_NOTE_OPERATION = 'native:memory-note-create'
export const MEMORY_BY_SCOPE =
  'Every agent, ours and an outside one, writes a note at any scope, project, personal or organization, with ' +
  '`memory-change` `act: create`, whose `scope` names who reads it: one operation for one act, so no agent weighs three. The door offers ' +
  'this route to no client and keeps it only so a card a person accepts from before still applies'
export const PERSONAL_MEMORY =
  'The agent keeps or forgets a note about the person directly: only that person reads it, and the route records the conversation and answer it came from'
export const TASK =
  'The agent hands work over as a task with `task-delegate`, directly: the person asked for it in the chat, a proposal would hold the work until someone accepts a card, and the task card says it is queued, not done'
export const CANVAS =
  'The agent writes on the canvas directly, as it did with its own canvas tools: its marks stay proposals until a person takes ' +
  'them over unless the person asked for exactly that mark, setting, changing and deleting follow the office’s agent-direct-edits ' +
  'flag, and every act lands in the change ledger the person undoes from'
export const INTAKE_READING =
  'the intake reading’s own reads and writes, which no person makes: the job sends a turn envelope with its id, which only that run holds, ' +
  'and the route checks the id; a person’s token has no job to name, and the rows move to a job credential once one exists'

export const PROPOSAL_CREATE =
  'The agent stores the change it suggests as a proposal the person applies or dismisses on its card; creating one changes ' +
  'nothing in the workspace, so it runs directly. A person’s token makes no proposal to that person: it writes as them, on ' +
  'their own yes where the operation asks for one, until a client may choose proposed writes'

export const CROSS_PROJECT =
  'Every agent looks things up in the office’s other projects: a turn within its conversation’s reach, a person’s token with ' +
  'the person’s reach. The route judges that reach and records the hand-out itself, so the read gate lets it through ' +
  '(selfJudged); our agent’s client serves the search and the brief as named tools that render the hits as citable sources'
