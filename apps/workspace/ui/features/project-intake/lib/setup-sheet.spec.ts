import { beforeEach, describe, expect, it } from 'vitest'
import { INTAKE_COMPLETED, INTAKE_READING, INTAKE_READY } from '@/app/dev/_fixtures/project-intake'
import { setupSheetTarget } from './setup-address'
import { setupHref, setupProgressOf, useSetupSheet, withoutSetup } from './setup-sheet'

describe('setupProgressOf', () => {
  it('says where an unfinished setup stands: its step, the questions open, and the documents', () => {
    expect(setupProgressOf(INTAKE_READY, 'questions')).toEqual({
      step: 'questions',
      position: 4,
      total: 5,
      openQuestions: 4,
      documents: { read: 23, total: 23 },
    })
  })

  it('counts the documents a running reading has opened', () => {
    expect(setupProgressOf(INTAKE_READING, 'reading')?.documents).toEqual({ read: 9, total: 23 })
  })

  it('has nothing to say once the setup is finished', () => {
    expect(setupProgressOf(INTAKE_COMPLETED, 'profile')).toBeNull()
  })
})

describe('the setup in the address', () => {
  it('opens the sheet over the page it is asked from, keeping that page’s own parameters', () => {
    expect(setupHref('p1', '/app/projects/p1/chat', 'session=c1', 'questions')).toBe(
      '/app/projects/p1/chat?session=c1&setup=questions'
    )
  })

  it('opens it over the chat when asked from outside the project', () => {
    expect(setupHref('p1', '/app/projects/p2/files', 'x=1', 'filing')).toBe('/app/projects/p1/chat?setup=filing')
  })

  it('closes it by dropping the step and the create dialog’s handover, nothing else', () => {
    expect(withoutSetup('/app/projects/p1/files', 'setup=profile&drop=new-project:abc&folder=f1')).toBe(
      '/app/projects/p1/files?folder=f1'
    )
    expect(withoutSetup('/app/projects/p1/chat', 'setup=profile')).toBe('/app/projects/p1/chat')
  })

  it('sends the old setup route to the sheet over the chat, with its step, or resuming', () => {
    expect(setupSheetTarget('p1', 'questions', undefined)).toBe('/app/projects/p1/chat?setup=questions')
    expect(setupSheetTarget('p1', 'documents', undefined)).toBe('/app/projects/p1/chat?setup=resume')
    expect(setupSheetTarget('p1', undefined, 'nonsense')).toBe('/app/projects/p1/chat?setup=resume')
  })
})

describe('useSetupSheet', () => {
  beforeEach(() => useSetupSheet.setState({ progress: {} }))

  it('holds each project’s progress until the sheet withdraws it', () => {
    const progress = setupProgressOf(INTAKE_READY, 'questions')
    useSetupSheet.getState().publish('p1', progress)
    expect(useSetupSheet.getState().progress.p1).toEqual(progress)

    useSetupSheet.getState().publish('p1', null)
    expect(useSetupSheet.getState().progress).toEqual({})
  })
})
