import { afterEach, describe, expect, it, vi } from 'vitest'
import { PHONE_QUERY } from '@/hooks/phone-on-its-side'
import { answerReadIn } from './answer-read-in'

const screenIs = (narrow: boolean): void => {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query) => ({ matches: narrow && query === PHONE_QUERY, media: query }) as unknown as MediaQueryList
  )
}

const insideTheCadProgram = (): void => {
  window.CadHost = { getStatus: vi.fn(), connect: vi.fn(), openInBrowser: vi.fn() }
}

describe('answerReadIn: where the asker will read the answer, from what the page knows', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    delete window.CadHost
  })

  it('is the window inside the CAD program when the page runs there at phone width', () => {
    insideTheCadProgram()
    screenIs(true)
    expect(answerReadIn()).toBe('cad_window')
  })

  it('is a phone-width screen anywhere else at that width', () => {
    screenIs(true)
    expect(answerReadIn()).toBe('phone')
  })

  it('is a wide screen once the phone layout does not apply, also inside the CAD program', () => {
    screenIs(false)
    expect(answerReadIn()).toBe('wide_screen')
    insideTheCadProgram()
    expect(answerReadIn()).toBe('wide_screen')
  })

  it('says nothing where the page cannot measure its window', () => {
    vi.stubGlobal('matchMedia', undefined)
    expect(answerReadIn()).toBeNull()
  })
})
