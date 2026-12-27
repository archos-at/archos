import { defineLifecycle } from '@/shared/lifecycle/define-lifecycle'
import type { AgentWakeStatus, AnnotationStatus } from './types'

export const ANNOTATION_LIFECYCLE = defineLifecycle<
  AnnotationStatus,
  'accept' | 'dismiss' | 'resolve' | 'reopen' | 'setAside' | 'undoSetAside'
>({
  id: 'annotation',
  initial: 'proposed',
  bornAs: ['open'],
  states: {
    proposed: { on: { accept: 'open', dismiss: 'dismissed', setAside: 'dismissed' } },
    open: { on: { resolve: 'resolved', dismiss: 'dismissed', setAside: 'dismissed' } },
    resolved: { on: { reopen: 'open' } },
    dismissed: { on: { reopen: 'open', undoSetAside: 'proposed' } },
  },
})

/** Only a finding is set aside, with its reason (set-aside.ts); a PATCH dismisses only a proposal, a BCF file also an open mark that is no finding. */
export const dismissesByUpdate = (from: AnnotationStatus, byFile = false): boolean => from === 'proposed' || (byFile && from === 'open')

export const AGENT_WAKE_LIFECYCLE = defineLifecycle<
  AgentWakeStatus,
  'start' | 'answer' | 'stop' | 'suppress' | 'refuse' | 'fail'
>({
  id: 'agent-wake',
  initial: 'queued',
  bornAs: ['suppressed'],
  states: {
    queued: {
      on: { start: 'started', answer: 'answered', stop: 'stopped', suppress: 'suppressed', refuse: 'refused', fail: 'failed' },
    },
    started: { on: { answer: 'answered', stop: 'stopped', fail: 'failed' } },
    answered: { type: 'final' },
    stopped: { type: 'final' },
    suppressed: { type: 'final' },
    refused: { type: 'final' },
    failed: { type: 'final' },
  },
})
