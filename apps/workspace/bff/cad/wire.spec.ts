import { describe, expect, it } from 'vitest'
import contract from '../../../../contracts/cad-connector.json'
import {
  CAD_CALL_KINDS,
  CAD_ERROR_CODES,
  CAD_LIMITS,
  CAD_PROTOCOL,
  CAD_REACHES,
  cadAppliedSchema,
  cadChangeInputSchema,
  cadChangeProposalSchema,
  cadElementsInputSchema,
  cadEnrollSchema,
  cadReadInputSchema,
  cadRehearsalSchema,
  cadResultSchema,
  cadSyncSchema,
  cadZonesSchema,
  fromMachine,
} from './wire'
import { cadShowCallSchema } from './show-wire'
import { cadUndoneSchema } from './take-back-wire'
import { cadPiece, cadStateFrame } from './states/piece'
import { hashOf, stateHash } from './states/state-hash'
import { cadPiecesSchema, cadPiecesWantedSchema, cadStateSchema } from './states/state-wire'

const { examples, kinds } = contract
const HASH = 'a'.repeat(64)

describe('the wire both sides of the connector share', () => {
  it('keeps the protocol and the limits of the contract', () => {
    expect(CAD_PROTOCOL).toBe(contract.protocol)
    expect(CAD_LIMITS).toEqual(contract.limits)
  })

  it('names the kinds and error codes of the contract, no more and no fewer', () => {
    expect([...CAD_CALL_KINDS].sort()).toEqual(Object.keys(kinds).sort())
    expect([...CAD_ERROR_CODES].sort()).toEqual(Object.keys(contract.errorCodes).sort())
  })

  it('reads what the connector sends in every example', () => {
    expect(cadEnrollSchema.parse(examples.enrollRequest)).toEqual(examples.enrollRequest)
    expect(cadSyncSchema.parse(examples.syncRequest)).toEqual(examples.syncRequest)
    expect(cadResultSchema.parse(examples.resultCompleted)).toEqual(examples.resultCompleted)
    expect(cadResultSchema.parse(examples.resultFailed)).toEqual(examples.resultFailed)
    expect(cadRehearsalSchema.parse({ ...kinds.rehearse.result, basis: HASH }).unrehearsed).toEqual(kinds.rehearse.result.unrehearsed)
    expect([...CAD_REACHES].sort()).toEqual(Object.keys(kinds.rehearse.reaches).sort())
    expect(cadAppliedSchema.parse(kinds.apply.result)).toMatchObject({ takeBack: 'whole', stays: [], trail: kinds.apply.result.trail })
    expect(cadZonesSchema.parse(kinds.zones.result).trail).toEqual(kinds.undo.input.trail)
    expect(cadUndoneSchema.parse(kinds.undo.result)).toEqual(kinds.undo.result)
  })

  it('takes the state of an open model as the connector sends it, and counts the same hash over it', () => {
    const { stateMissing, statePieces, state, stateAnswer } = examples
    expect(cadPiecesWantedSchema.parse(stateMissing)).toEqual(stateMissing)
    expect(cadPiecesSchema.parse(statePieces)).toEqual(statePieces)
    expect(cadStateSchema.parse(state)).toEqual(state)
    expect(cadPiece.parse(JSON.parse(statePieces.pieces[0])).elementId).toBe('AW_01')
    expect(cadStateFrame.parse(JSON.parse(state.frame)).storeys).toHaveLength(1)
    expect(stateMissing.hashes).toEqual([hashOf(statePieces.pieces[0])])
    expect(stateHash(state.frame, state.elements)).toBe(stateAnswer.contentHash)
  })

  it('drops what Postgres refuses to store, in names, keys and values', () => {
    const sent = JSON.parse('{"outcome":"completed","result":{"a\\u0000b":["T\\u0000-01",{"x":"\\ud800"}],"n":1}}')
    expect(fromMachine(cadResultSchema).parse(sent)).toEqual({ outcome: 'completed', result: { ab: ['T-01', { x: '\ufffd' }], n: 1 } })
  })

  it('sends the connector inputs of the shape the examples show', () => {
    expect(cadElementsInputSchema.parse(kinds.elements.input)).toEqual(kinds.elements.input)
    expect(cadChangeInputSchema.parse(kinds.rehearse.input)).toEqual(kinds.rehearse.input)
    expect(cadShowCallSchema.parse(kinds.show.input)).toEqual(kinds.show.input)
  })
})

describe('what an agent may ask', () => {
  it('refuses a change that changes nothing', () => {
    expect(cadChangeInputSchema.safeParse({ title: 'Nothing' }).success).toBe(false)
  })

  it('takes three short cautions about a change, or none, and no blank one', () => {
    const cautioned = (cautions?: unknown) => cadChangeProposalSchema.safeParse({ title: 'x', steps: [{ command: 'any', params: {} }], cautions })
    const longest = 'x'.repeat(160)
    expect(cautioned().data?.cautions).toEqual([])
    expect(cautioned([]).data?.cautions).toEqual([])
    expect(cautioned([` ${longest} `, 'b', 'c']).data?.cautions).toEqual([longest, 'b', 'c'])
    for (const refused of [['a', 'b', 'c', 'd'], [`${longest}x`], [' '], 'a']) expect(cautioned(refused).success).toBe(false)
  })

  it('takes a caution about some of the elements only with at least one of them named by its identity', () => {
    const cautioned = (cautions?: unknown) => cadChangeProposalSchema.safeParse({ title: 'x', steps: [{ command: 'any', params: {} }], cautions })
    const guid = '3F2504E0-4F89-11D3-9A0C-0305E82C3301'
    expect(cautioned([{ text: ' Zwei sind Sonnenschutz. ', elements: [guid] }]).data?.cautions).toEqual([{ text: 'Zwei sind Sonnenschutz.', elements: [guid] }])
    for (const refused of [[{ text: 'a', elements: [] }], [{ text: 'a', elements: ['F-1'] }], [{ text: ' ', elements: [guid] }]]) expect(cautioned(refused).success).toBe(false)
  })

  it('refuses a field it does not know, so a misspelt filter never reads as no filter', () => {
    expect(cadReadInputSchema.safeParse({ view: 'elements', type: ['Wall'] }).success).toBe(false)
  })

  it('refuses one instance reported twice', () => {
    const [instance] = examples.syncRequest.instances
    expect(cadSyncSchema.safeParse({ ...examples.syncRequest, instances: [instance, instance] }).success).toBe(false)
  })
})
