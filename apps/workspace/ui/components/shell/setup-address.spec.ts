// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest'
import { setupHref, setupSheetTarget, withoutSetup } from './setup-address'
import { useSetupProgressStore, type SetupProgress } from './setup-progress'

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
    expect(setupSheetTarget('p1', 'questions', null)).toBe('/app/projects/p1/chat?setup=questions')
    expect(setupSheetTarget('p1', 'documents', null)).toBe('/app/projects/p1/chat?setup=resume')
    expect(setupSheetTarget('p1', undefined, 'new-project:k')).toBe('/app/projects/p1/chat?setup=resume&drop=new-project%3Ak')
  })
})

describe('useSetupProgressStore', () => {
  const progress: SetupProgress = { step: 'questions', position: 4, total: 5, openQuestions: 3, documents: null }

  beforeEach(() => useSetupProgressStore.setState({ shown: null }))

  it('holds the shown project’s setup until that project withdraws it', () => {
    useSetupProgressStore.getState().publish('p1', progress)
    expect(useSetupProgressStore.getState().shown).toEqual({ projectId: 'p1', progress })

    useSetupProgressStore.getState().publish('p2', null)
    expect(useSetupProgressStore.getState().shown?.projectId).toBe('p1')

    useSetupProgressStore.getState().publish('p1', null)
    expect(useSetupProgressStore.getState().shown).toBeNull()
  })
})
