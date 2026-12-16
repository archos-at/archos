/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { observedLawLookup } from './law-lookup-trace'

const asked = { question: 'Abstand zur Grundgrenze', instrument: 'NÖ BO 2014', projectId: 'proj_1' }

describe('observedLawLookup', () => {
  it('shows the question without the project and counts hits and the laws named', () => {
    const body = { sources: [{ title: 'NÖ BO 2014', text: 'secret' }, { title: 'NÖ BO 2014' }, { title: 'NÖ ROG' }] }
    expect(observedLawLookup(asked, { status: 200, ok: true, body })).toEqual({
      input: { question: 'Abstand zur Grundgrenze', instrument: 'NÖ BO 2014' },
      output: { hits: 3, laws: ['NÖ BO 2014', 'NÖ ROG'] },
    })
  })

  it('names the miss reason when no passage answered', () => {
    const body = { result: 'No RIS passage answered x.\nSearched: x.', sources: [] }
    expect(observedLawLookup(asked, { status: 200, ok: true, body }).output).toEqual({
      hits: 0,
      laws: [],
      miss: 'No RIS passage answered x.',
    })
  })

  it('names the refusal code, and a call that never ran', () => {
    expect(observedLawLookup(asked, { status: 403, ok: false, body: { code: 'other_project' } }).output).toEqual({
      status: 'refused',
      reason: 'other_project',
    })
    expect(observedLawLookup(asked, null).output).toEqual({ status: 'not_run' })
  })
})
