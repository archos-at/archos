import type { OperationInput } from './dispatch'
import { MAYBE_CHANGED, NOTHING_CHANGED } from './first-words'
import { flatFieldsGiven, shownFieldsOf } from './flat-call'
import { placeOfRoute } from './place-of-route'
import { isIdField, sourceWords } from './id-sources'
import { type GivenId, nameSearchLine } from './input-refusal'
import { describedWords } from './input-words'
import { type AgentOperation, annotationsOf } from './operation'
import { SHELF_WORD } from './shelf-word'

export function changedOnFailure(op: AgentOperation): string {
  return annotationsOf(op).readOnlyHint ? NOTHING_CHANGED : MAYBE_CHANGED
}

function whereTheIdsAre(op: AgentOperation, input: OperationInput): string {
  const place = placeOfRoute(op)
  const given = flatFieldsGiven(op, place, input)
  if (!given) return ''
  const shown = shownFieldsOf(op, place, input)
  const ids = Object.entries(given.fields)
    .filter(([name]) => isIdField(name) && shown.has(name))
    .map(([name, value]): GivenId => ({ name, value, description: describedWords(shown.get(name)?.schemas ?? []) }))
  const said = ids.flatMap(({ name, description }) => {
    const words = [description, sourceWords(place.op.name, name, description)].filter(Boolean).join('; ')
    return words ? [`"${name}": ${words}`] : []
  })
  const sources = [...(place.shelf === 'project' ? [`"${SHELF_WORD}": a project id, from project-list`] : []), ...said].join('. ')
  const search = nameSearchLine(place.op, ids)
  return [sources && `${sources}.`, search].filter(Boolean).join('\n')
}

export function nextStepAfter(op: AgentOperation, input: OperationInput, status: number): string {
  if (status >= 500) return changedOnFailure(op)
  return status === 404 ? whereTheIdsAre(op, input) : ''
}
