import type { Exposure, WithheldCategory } from './exposure.config'

export const externalOnly = (reason: string) => ({ external: true, agent: false, reason }) as const satisfies Exposure

export const withheldAs = (category: WithheldCategory, reason: string) =>
  ({ external: false, agent: false, withheld: { category, reason } }) as const satisfies Exposure

export const OFFERED = { external: true, agent: true } as const satisfies Exposure

export const SENSITIVE = externalOnly(
  'its `sensitivity` widens access, touches a secret or turns a control down: an outside agent sees it only under ' +
    'the organization’s opt-in and the step-up scope, and accepting a card the agent worded is not the confirmation it needs',
)

export const DECISION = externalOnly(
  'the person decides a proposal, or undoes a change, on its own card; the agent never decides it for them',
)

export const ASK = externalOnly(
  'how another agent consults the workspace’s agent; the agent never asks itself (ADR-0124, the recursion lock)',
)

export const ARCHIVE_BYTES = externalOnly(
  'The agent holds no Outlook archive: the bytes come from the person’s disk, and a part is larger than any proposal a person can read',
)

export const HELD_MAIL = {
  external: false,
  agent: false,
  reason:
    'held mail is unconfirmed third-party content nobody has filed yet, and a mail can carry instructions aimed at whoever reads it: ' +
    'no agent reads it on a person’s token or a turn, ours or an outside one; every agent reads it once a person filed it into the project',
} as const satisfies Exposure

export const APP_ONLY = {
  external: false,
  agent: false,
  app: true,
  reason:
    'pressed by the person on the agent’s card inside their own assistant (an MCP App); listed with `visibility: ["app"]`, so ' +
    'the host keeps it from the model, and it runs the catalog operation it names through that operation’s route',
} as const satisfies Exposure

export const NATIVE_READ = 'The agent reads with this native tool itself; the door offers it to outside agents'
export const MEMORY =
  'The agent keeps a note directly, as the person and with their permission: the person asked it to remember, or the turn established it, ' +
  'and a proposal would lose it; the route records the conversation it came from and keeps a restricted one in its project'
export const MEMORY_NOTE_OPERATION = 'native:memory-note-create'
export const MEMORY_BY_SCOPE =
  'Every agent, ours and an outside one, writes a note at any scope, project, personal or organization, with ' +
  '`memory-note-create`, whose `scope` names who reads it: one operation for one act, so no agent weighs three'
export const PERSONAL_MEMORY =
  'The agent keeps or forgets a note about the person directly: only that person reads it, and the route records the conversation and answer it came from'
export const TASK =
  'The agent hands work over as a task with `task-delegate`, directly: the person asked for it in the chat, a proposal would hold the work until someone accepts a card, and the task card says it is queued, not done'
export const TASK_CREATE =
  'The agent hands work over with `task-delegate`, which carries its conversation; this creates a task from a form, without one'
export const SKILL_READ =
  'The agent is given the office’s skills at turn start and reads one with its own `read_file`, which the turn records; the door offers them to outside agents'
export const ANSWER_ANNOTATION =
  'Setting an answer as an annotation is the person’s step after reading it; the agent marks a place itself with ' +
  'its canvas tools while it answers'
export const CANVAS =
  'The agent writes on the canvas directly, as it did with its own canvas tools: its marks stay proposals until a person takes ' +
  'them over unless the person asked for exactly that mark, setting, changing and deleting follow the office’s agent-direct-edits ' +
  'flag, and every act lands in the change ledger the person undoes from'
export const DRAWING_CALIBRATION =
  'a person’s calibration of a PDF drawing: the chat agent proposes one on a card the person confirms, while an outside agent ' +
  'would set it with no card, so the door offers none of the three until that is decided'

export const INTAKE_READING =
  'the intake reading’s own writes, which no person makes: it runs as a background job and reads or records a project’s setup with the job’s id, which only that run holds'

export const PROPOSAL_CREATE =
  'The agent stores the change it suggests as a proposal the person applies or dismisses on its card; creating one changes ' +
  'nothing in the workspace, so it runs directly. A person decides proposals and makes no proposal to themselves, and an ' +
  'outside agent writes as the person instead'

export const CROSS_PROJECT =
  'The agent looks things up in the office’s other projects, through a presenter that renders the hits as citable sources (the ' +
  'search and the brief are named tools, the project list a generic call); the route judges the conversation’s reach and ' +
  'records the hand-out itself, so the read gate lets it through (selfJudged)'
