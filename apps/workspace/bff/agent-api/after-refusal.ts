import type { OperationInput } from './dispatch'
import { MAYBE_CHANGED, NOTHING_CHANGED } from './first-words'
import { flatFieldsGiven, shownFieldsOf } from './flat-call'
import { placeOfRoute } from './place-of-route'
import { isIdField, sourceWords } from './id-sources'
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
  const ids = Object.keys(given.fields).filter((name) => isIdField(name) && shown.has(name))
  const said = ids.flatMap((name) => {
    const described = describedWords(shown.get(name)?.schemas ?? [])
    const source = sourceWords(place.op.name, name, described)
    const words = [described, source].filter(Boolean).join('; ')
    return words ? [`"${name}": ${words}`] : []
  })
  return [...(place.shelf === 'project' ? [`"${SHELF_WORD}": a project id, from project-list`] : []), ...said].join('. ')
}

export function nextStepAfter(op: AgentOperation, input: OperationInput, status: number): string {
  if (status >= 500) return changedOnFailure(op)
  const ids = status === 404 ? whereTheIdsAre(op, input) : ''
  return ids && `${ids}.`
}
