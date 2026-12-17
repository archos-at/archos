import { findDoorOperation } from './catalog'
import type { OperationInputError } from './dispatch'
import { corrected } from './call-repair'
import { type Flat, doorInputOf, flatFieldsGiven } from './flat-call'
import { placeOfRoute } from './place-of-route'
import { NOT_RUN } from './first-words'
import { reasonsOf } from './input-reasons'
import { type AgentOperation, type DoorOperation, isMerged, variantRoutesOf } from './operation'
import type { CallRefusal, ShownValue } from './variants'

const MOST_CALL_CHARS = 6_000

export function takesSecrets(op: DoorOperation): boolean {
  return (isMerged(op) ? variantRoutesOf(op) : [op]).some((route) => route.sensitivity === 'secret')
}

export function sendLine(name: string, input: Flat): string | null {
  const op = findDoorOperation(name)
  if (op && takesSecrets(op)) return null
  const call = JSON.stringify({ name, input })
  return call.length > MOST_CALL_CHARS ? null : `Send: call-operation ${call}`
}

const sentence = (text: string): string => (/[.!?…)]$/.test(text) && !text.endsWith(')') ? text : `${text}.`)

export function notRun(reason: string, call: string | null = null): string {
  return `${NOT_RUN} ${sentence(reason)}${call ? `\n${call}` : ''}`
}

export function inputRefusal(route: AgentOperation, error: OperationInputError): string {
  if (!error.refused) return notRun(error.message)
  const { input, faults } = error.refused
  const place = placeOfRoute(route)
  const given = flatFieldsGiven(route, place, input)
  const { input: call, advice } = given ? corrected(place.op, doorInputOf(place, given)) : { input: null, advice: undefined }
  return notRun(reasonsOf(place, route, input, faults, advice), call && sendLine(place.op.name, call))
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

export function routingRefusal(op: DoorOperation, given: Flat, trouble: CallRefusal, shows?: ShownValue): string {
  const { input } = corrected(op, given, shows)
  const reason = input && trouble.about === 'value' ? valueReason(op, given, input) : null
  return notRun(reason ?? trouble.refusal, input && sendLine(op.name, input))
}
