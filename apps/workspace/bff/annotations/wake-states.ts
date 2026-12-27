export const AGENT_WAKE_TRIGGERS = ['thread_mention', 'thread_reply', 'assigned'] as const
export type AgentWakeTrigger = (typeof AGENT_WAKE_TRIGGERS)[number]

export const AGENT_WAKE_STATUSES = [
  'queued',
  'started',
  'answered',
  'stopped',
  'suppressed',
  'refused',
  'failed',
] as const
export type AgentWakeStatus = (typeof AGENT_WAKE_STATUSES)[number]

export const WAKE_OUTCOMES = ['none', 'off', 'queued', 'suppressed'] as const
export type WakeOutcome = (typeof WAKE_OUTCOMES)[number]
