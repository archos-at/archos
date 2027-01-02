import 'server-only'
import { ApiError, ConflictError, NotFoundError, ServiceUnavailableError, UnprocessableError } from '@/lib/api/errors'
import { NOT_REVERTIBLE, type NotRevertible } from './change-undo'
import { UNLICENSED_MESSAGE, type CadCallError, type CadConflict } from './wire'

export type OpenModelLink = 'this_project' | 'other_project' | 'no_project'

export interface OpenModel {
  readonly name: string
  readonly link: OpenModelLink
}

const LINK_SAID: Record<OpenModelLink, string> = {
  this_project: 'another model of this project',
  other_project: 'linked to another project',
  no_project: 'linked to no project',
}

const quoted = (names: readonly string[]): string => names.map((name) => `"${name}"`).join(', ')

const NOT_OPEN = 'No model of this project is open in the CAD program'

const ASKED_NOT_OPEN = 'The model of this project that was asked for is not open in the CAD program'

export type ElsewhereLink = Exclude<OpenModelLink, 'this_project'>

const elsewhere = (open: readonly OpenModel[]): { name: string; link: ElsewhereLink }[] =>
  open.flatMap(({ name, link }) => (link === 'this_project' ? [] : [{ name, link }]))

const openSaid = (open: readonly OpenModel[]): string =>
  `open is ${open.map(({ name, link }) => `"${name}" (${LINK_SAID[link]})`).join(', ')}. ` +
  'Open this project’s model, or link the open one to this project if it is this project’s. Nothing was changed.'

export const noModel = (open: readonly OpenModel[] = []): ApiError => {
  if (open.length === 0) return new ConflictError(`${NOT_OPEN}. Open it, and link it to this project if it is new.`, { reason: 'no_model' })
  const others = elsewhere(open)
  return others.length === open.length
    ? new ConflictError(`${NOT_OPEN}; ${openSaid(open)}`, { reason: 'other_model', changed: 'none', open: others })
    : new ConflictError(`${ASKED_NOT_OPEN}; ${openSaid(open)}`, { reason: 'no_model', changed: 'none', open: open.map(({ name }) => name) })
}

export const otherModelOpen = (wanted: string, open: readonly string[]): ApiError =>
  new ConflictError(
    open.length > 0
      ? `"${wanted}" is not open in the CAD program; open is ${quoted(open)}. Open "${wanted}" and try again. Nothing was changed.`
      : `"${wanted}" is not open in the CAD program. Open it and try again. Nothing was changed.`,
    { reason: 'no_model', changed: 'none', wanted, open }
  )

export const severalModels = (models: { projectKey: string; projectName: string }[]): ApiError =>
  new ConflictError('Several models of this project are open. Name one by its projectKey.', { reason: 'several_models', models })

export const noAnswer = (): ApiError =>
  new ServiceUnavailableError('The CAD program did not answer in time. Nothing was changed.', { reason: 'timeout', changed: 'none' })

export const tooManyCalls = (): ApiError =>
  new ConflictError('The CAD program is still working on earlier questions. Try again shortly.', { reason: 'unavailable', changed: 'none' })

export function callFailure(error: CadCallError): ApiError {
  const details = { reason: error.code, changed: error.changed }
  switch (error.code) {
    case 'drift':
      return new ConflictError(error.message, details)
    case 'unavailable':
    case 'drawing':
    case 'timeout':
    case 'internal':
      return new ServiceUnavailableError(error.message, details)
    case 'unlicensed':
      return new UnprocessableError(UNLICENSED_MESSAGE, details)
    case 'refused':
    case 'invalid':
    case 'archicad':
      return new UnprocessableError(error.message, details)
  }
}

export const callGone = (): ApiError => new NotFoundError('That work is finished and its result was taken, or it was given up.')

export const changeSuperseded = (by: string): ApiError =>
  new ConflictError('A newer preview replaced this change. Decide the newer one. Nothing was changed.', { reason: 'superseded', changed: 'none', supersededBy: by })

export const changeDismissed = (): ApiError =>
  new ConflictError('This change was dismissed. Ask for it again to see it anew. Nothing was changed.', { reason: 'dismissed', changed: 'none' })

export const changeWithdrawn = (): ApiError =>
  new ConflictError('This change was withdrawn. Ask for it again to see it anew. Nothing was changed.', { reason: 'withdrawn', changed: 'none' })

export const alreadyDecided = (title: string): ApiError =>
  new ConflictError(`"${title}" was already applied, or is being applied: it can only be taken back now.`, { reason: 'already_applied', changed: 'none' })

export const changeRefused = (): ApiError =>
  new ConflictError('The model had changed since this preview, so the change was refused. Ask for it again to see it anew. Nothing was changed.', { reason: 'refused', changed: 'none' })

export const changeUnknown = (): ApiError =>
  new ConflictError('The connection broke while this change was written, so nobody knows whether it was. Look at the model before asking for it again.', { reason: 'unknown', changed: 'unknown' })

export const nothingToReplace = (ids: string[]): ApiError =>
  new UnprocessableError('`replaces` names a preview that does not exist in this project.', { reason: 'unknown_change', changed: 'none', ids })

export const notInPreview = (guids: string[]): ApiError =>
  new UnprocessableError('Only elements of the preview can be left out. Nothing was changed.', { reason: 'not_in_preview', changed: 'none', guids })

export const cautionNamesOthers = (guids: string[]): ApiError =>
  new UnprocessableError('A caution names elements that are not in the preview. Name only elements the preview changes. Nothing was proposed.', { reason: 'not_in_preview', changed: 'none', guids })

export const nothingLeft = (): ApiError =>
  new UnprocessableError('Every element was left out, so there is nothing to apply.', { reason: 'nothing_left', changed: 'none' })

export const tiedTogether = (names: string, elements: CadConflict[]): ApiError =>
  new UnprocessableError(
    names
      ? `These elements go together and cannot be left out alone: ${names}. Nothing was changed.`
      : 'This change belongs together: single elements cannot be left out of it. Nothing was changed.',
    { reason: 'inseparable', changed: 'none', elements }
  )

export const notWrittenByChange = (): ApiError =>
  new UnprocessableError('This change wrote no such file. Name one as an applied change gives it in `touches`.', { reason: 'not_written', changed: 'none' })

export const notRevertible = (why: NotRevertible): ApiError =>
  new UnprocessableError(`${NOT_REVERTIBLE[why]} Use the undo of the CAD program instead.`, { reason: 'not_revertible', why, changed: 'none' })

export const notLastStep = (names: string, elements: string[]): ApiError =>
  new ConflictError(
    `The model was worked on after this change, so the CAD program's undo would take that back too. ${names ? `Changed since: ${names}` : 'The elements of this change are as it left them'}. ` +
      'Nothing was changed. A new change that gives the former values can be previewed.',
    { reason: 'not_last', changed: 'none', elements }
  )

export const notAsBefore = (names: string, elements: string[]): ApiError =>
  new ConflictError(`The CAD program undid the change, but not everything is as it was before it${names ? `: ${names}` : ''}.`, {
    reason: 'not_as_before',
    changed: 'unknown',
    elements,
  })

export const editedMeanwhile = (names: string, conflicts: CadConflict[]): ApiError =>
  new ConflictError(`These elements were edited after the change: ${names}. Taking it back would undo that too. Nothing was changed.`, {
    reason: 'drift',
    changed: 'none',
    conflicts,
  })
