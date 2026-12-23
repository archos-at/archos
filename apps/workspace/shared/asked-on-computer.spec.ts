import { afterEach, describe, expect, it, vi } from 'vitest'
import { askedOnComputer, rememberAskingComputer } from './asked-on-computer'

const STUDIO = '0b8f2a8e-5a1c-4c62-9f0e-3d7d0e6b1a11'
const insideTheCadProgram = (): void => {
  window.CadHost = { getStatus: vi.fn(), connect: vi.fn(), openInBrowser: vi.fn() }
}

describe('askedOnComputer: the computer a question is typed on', () => {
  afterEach(() => {
    rememberAskingComputer(null)
    delete window.CadHost
  })

  it('is the one whose CAD program holds the page', () => {
    insideTheCadProgram()
    rememberAskingComputer(STUDIO)
    expect(askedOnComputer()).toBe(STUDIO)
  })

  it('is none in a browser, whatever the connection names', () => {
    rememberAskingComputer(STUDIO)
    expect(askedOnComputer()).toBeNull()
    insideTheCadProgram()
    expect(askedOnComputer()).toBeNull()
  })
})
