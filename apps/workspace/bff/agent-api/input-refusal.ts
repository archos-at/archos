import { findDoorOperation } from './catalog'
import type { OperationInputError } from './dispatch'
import { corrected, judged } from './call-repair'
import { type Flat, doorInputOf, flatFieldsGiven } from './flat-call'
import { placeOfRoute } from './place-of-route'
import { callText, fitsOnALine } from './call-text'
import { NOT_RUN } from './first-words'
import { searchForName } from './id-sources'
import type { Fault } from './input-faults'
import { reasonsOf } from './input-reasons'
import { describedWords } from './input-words'
import { type AgentOperation, type DoorOperation, isMerged, variantRoutesOf } from './operation'
import { SHELF_WORD } from './shelf-word'
import type { CallRefusal, ShownValue } from './variants'

export function takesSecrets(op: DoorOperation): boolean {
  return (isMerged(op) ? variantRoutesOf(op) : [op]).some((route) => route.sensitivity === 'secret')
}

export function sendLine(name: string, input: Flat): string | null {
  const op = findDoorOperation(name)
  if (op && takesSecrets(op)) return null
  const call = { name, input }
  return fitsOnALine(call) ? `Send: ${callText(call)}` : null
}

const sentence = (text: string): string => (/[.!?…)]$/.test(text) && !text.endsWith(')') ? text : `${text}.`)

export function notRun(reason: string, call: string | null = null): string {
  return `${NOT_RUN} ${sentence(reason)}${call ? `\n${call}` : ''}`
}

export interface GivenId {
  readonly name: string
  readonly description: string
  readonly value: unknown
}

export function nameSearchLine(asked: DoorOperation, ids: readonly GivenId[]): string | null {
  if (takesSecrets(asked)) return null
  for (const { name, description, value } of ids) {
    const search = searchForName(asked.name, name, description, value)
    const op = search && findDoorOperation(search.name)
    if (!search || !op) continue
    const result = judged(op, search.input)
    if ('faults' in result && result.faults.length === 0) return sendLine(search.name, search.input)
  }
  return null
}

const wrongIds = (faults: readonly Fault[]): GivenId[] =>
  faults
    .filter(({ kind }) => kind === 'wrong')
    .map(({ path, schemas, value }) => ({ name: String(path.findLast((step) => typeof step === 'string')), description: describedWords(schemas), value }))

export function inputRefusal(route: AgentOperation, error: OperationInputError): string {
  if (!error.refused) return notRun(error.message)
  const { input, faults } = error.refused
  const place = placeOfRoute(route)
  const given = flatFieldsGiven(route, place, input)
  const { input: call, advice } = given ? corrected(place.op, doorInputOf(place, given)) : { input: null, advice: undefined }
  return notRun(reasonsOf(place, route, input, faults, advice), call ? sendLine(place.op.name, call) : nameSearchLine(place.op, wrongIds(faults)))
}

function valueReason(op: DoorOperation, given: Flat, call: Flat): string | null {
  if (!isMerged(op)) return null
  const held = given[op.discriminator]
  const meant = String(call[op.discriminator])
  if (held === meant) return null
  return held === undefined
    ? `${op.name} needs ${op.discriminator}; with these fields it is "${meant}"`
    : `${op.name} has no ${op.discriminator} ${JSON.stringify(held)}; it is "${meant}"`
}

const projectsNamed = (given: Flat): GivenId[] =>
  [given[SHELF_WORD], given.projectId].map((value) => ({ name: 'projectId', description: '', value }))

export function routingRefusal(op: DoorOperation, given: Flat, trouble: CallRefusal, shows?: ShownValue): string {
  const { input } = corrected(op, given, shows)
  const reason = input && trouble.about === 'value' ? valueReason(op, given, input) : null
  return notRun(reason ?? trouble.refusal, input ? sendLine(op.name, input) : trouble.about === 'shelf' ? nameSearchLine(op, projectsNamed(given)) : null)
}
