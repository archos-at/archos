// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { INTAKE_COMPLETED, INTAKE_READING, INTAKE_READY } from '@/app/dev/_fixtures/project-intake'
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

  it('counts no open questions once work can start', () => {
    expect(setupProgressOf(INTAKE_READY, 'reading')).toMatchObject({ start: 'read', openQuestions: 0 })
    expect(setupProgressOf(INTAKE_READING, 'reading')).toMatchObject({ start: 'reading', openQuestions: 0 })
  })

  it('counts the documents a running reading has opened', () => {
    expect(setupProgressOf(INTAKE_READING, 'reading')?.documents).toEqual({ read: 9, total: 23 })
  })

  it('has nothing to say once the setup is finished', () => {
    expect(setupProgressOf(INTAKE_COMPLETED, 'profile')).toBeNull()
  })
})
