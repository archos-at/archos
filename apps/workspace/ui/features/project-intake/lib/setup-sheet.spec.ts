// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { INTAKE_COMPLETED, INTAKE_READING, INTAKE_READY } from '@/app/dev/_fixtures/project-intake'
import { questionRound } from './question-round'
import { setupProgressOf } from './setup-sheet'

describe('setupProgressOf', () => {
  it('says where an unfinished setup stands: its step, the questions open, and the documents', () => {
    expect(setupProgressOf({ ...INTAKE_READY, mode: 'closing' }, 'questions')).toEqual({
      step: 'questions',
      position: 4,
      total: 5,
      openQuestions: 4,
      documents: { read: 23, total: 23 },
    })
  })

  it('counts the open questions of an active project too, and never the voluntary documents', () => {
    expect(setupProgressOf(INTAKE_READY, 'reading')?.openQuestions).toBe(questionRound(INTAKE_READY).openIds.length)
    expect(questionRound(INTAKE_READY).openIds).not.toContain('documents')
  })

  it('counts the documents a running reading has opened', () => {
    expect(setupProgressOf(INTAKE_READING, 'reading')?.documents).toEqual({ read: 9, total: 23 })
  })

  it('has nothing to say once the setup is finished', () => {
    expect(setupProgressOf(INTAKE_COMPLETED, 'profile')).toBeNull()
  })
})
