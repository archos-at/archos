// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { INTAKE_CLOSING, INTAKE_COMPLETED, INTAKE_FAILED, INTAKE_READING, INTAKE_READY, INTAKE_WAITING } from '@/app/dev/_fixtures/project-intake'
import { setupProgressOf, setupWorkOf } from './setup-sheet'

describe('setupProgressOf', () => {
  it('says where an unfinished setup stands: its step, the questions open, and the documents', () => {
    expect(setupProgressOf(INTAKE_READY, 'questions', null)).toEqual({
      step: 'questions',
      position: 4,
      total: 5,
      openQuestions: 4,
      documents: { read: 23, total: 23 },
      activity: null,
    })
  })

  it('counts the documents a running reading has opened', () => {
    expect(setupProgressOf(INTAKE_READING, 'reading', 'analyzing')?.documents).toEqual({ read: 9, total: 23 })
  })

  it('has nothing to say once the setup is finished', () => {
    expect(setupProgressOf(INTAKE_COMPLETED, 'profile', null)).toBeNull()
  })

  it('leads from a finished reading to the questions it left open, or else to the profile', () => {
    expect(setupProgressOf(INTAKE_READY, 'reading', null)).toMatchObject({ activity: 'ready', step: 'questions' })
    expect(setupProgressOf(INTAKE_CLOSING, 'reading', null)).toMatchObject({ activity: 'ready', step: 'profile' })
  })

  it('stays on the reading that was interrupted, where it can be started again', () => {
    expect(setupProgressOf(INTAKE_FAILED, 'reading', null)).toMatchObject({ activity: 'failed', step: 'reading' })
  })
})

describe('setupWorkOf', () => {
  const idle = { uploading: false, awaiting: false }
  const arrived = { ...INTAKE_WAITING, counts: { ...INTAKE_WAITING.counts, unreadDocuments: 4 } }

  it('uploads first, then analyzes, from the moment the files are there', () => {
    expect(setupWorkOf(arrived, { uploading: true, awaiting: true })).toBe('uploading')
    expect(setupWorkOf(arrived, { uploading: false, awaiting: true })).toBe('analyzing')
    expect(setupWorkOf(INTAKE_READING, idle)).toBe('analyzing')
  })

  it('claims no work without documents, after the wait ran out, or once the reading ended', () => {
    expect(setupWorkOf(INTAKE_WAITING, { uploading: false, awaiting: true })).toBeNull()
    expect(setupWorkOf(arrived, idle)).toBeNull()
    expect(setupWorkOf(INTAKE_READY, idle)).toBeNull()
  })
})
