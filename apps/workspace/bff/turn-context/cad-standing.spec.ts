// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { CadStanding } from '@/lib/cad/turn-standing'
import { cadStandingLines } from './cad-standing'

const said = (over: Partial<CadStanding> = {}): string =>
  cadStandingLines({ switchedOn: true, systems: ['windows'], computers: [], ...over }).join('\n')

describe('what a turn knows of the product beside the CAD program', () => {
  it('names the way to set it up, that nothing changes by itself, and how it goes away again', () => {
    expect(said()).toContain('[/app/cad](/app/cad): load the file (Windows)')
    expect(said()).toContain('none is connected yet')
    expect(said()).toContain('never changes a model by itself')
    expect(said()).toContain('uninstall it with Archicad closed')
  })

  it('tells a computer that answers from one that does not, and which one the question comes from', () => {
    const computers = [
      { label: 'ThinkPad X1', live: true, asking: true },
      { label: 'Mac', live: false, asking: false },
    ]
    expect(said({ computers })).toContain(
      '"ThinkPad X1" connected right now, and this question was typed in Archicad there · "Mac" set up, Archicad is not running there'
    )
  })

  it('gives facts and leaves to the agent how to answer from them', () => {
    expect(said()).not.toMatch(/\b(no tool|no skill|no search|first and at once|answered from these lines)\b/)
  })

  it('never sends anyone to set up what the office does not have', () => {
    expect(said({ switchedOn: false, systems: [], computers: null })).toContain('not switched on')
    expect(said({ switchedOn: false, systems: [], computers: null })).not.toContain('/app/cad')
    expect(said({ systems: [] })).toContain('no installation file')
  })

  it('says nothing of a person’s computers where others read', () => {
    expect(said({ computers: null })).not.toContain('computers:')
  })
})
