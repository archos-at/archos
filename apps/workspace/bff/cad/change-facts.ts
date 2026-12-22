import { elementsIn, namesOf } from './change-selection'
import type { AppliedChange } from './change-undo'
import type { DecisionSource } from '@/lib/autonomy/wire'
import type { CadChangeState, CadChangeOutcome, CadChangeRow, CadOutdatedZone } from './wire'

export interface DecidedChange extends Pick<AppliedChange, 'title' | 'changes' | 'leftOutRows' | 'outcome'> {
  id: string
  status: CadChangeState
  supersededBy: string | null
  decidedThrough: DecisionSource | null
}

/** One entry per element, so that an element with several values is named once. */
const oncePerElement = (rows: readonly CadChangeRow[]): CadChangeRow[] => [...new Map(rows.map((row) => [row.guid ?? row, row])).values()]

const MISSED_SHOWN = 5
const nameOf = (rows: readonly CadChangeRow[], guid: string | null): string => namesOf(rows.filter((row) => row.guid === guid).slice(0, 1)) || 'an element'

const zoneNames = (zones: readonly CadOutdatedZone[]): string => {
  const names = zones.slice(0, MISSED_SHOWN).map(({ elementId, number, name, guid }) => elementId ?? ([number, name].filter(Boolean).join(' ') || guid))
  return [...names, ...(zones.length > MISSED_SHOWN ? [`${zones.length - MISSED_SHOWN} more`] : [])].join(', ')
}

function appliedWords({ changes, outcome, leftOutRows, decidedThrough }: DecidedChange): string[] {
  const { verified, unverified, alsoChanged = [], missed = [], notConfirmed = [], outdatedZones = [], updatedZones = [], zonesFollow = false, answered = 0 } = outcome ?? {}
  const words = [`applied ${decidedThrough === 'mode' ? 'at once, as the person lets safe changes be done,' : 'by the person'} to ${elementsIn(changes)} element(s)`]
  if (verified !== undefined) words.push(`${verified} of ${verified + (unverified ?? 0)} value(s) read back as asked`)
  if (answered > 0) words.push(`${answered} step(s) carried out by Archicad's own word, which cannot be read back`)
  if (missed.length > 0) words.push(`NOT written: ${missed.slice(0, MISSED_SHOWN).map(({ guid, message }) => `${guid === null ? 'a step' : nameOf(changes, guid)} (${message})`).join(', ')}`)
  if (notConfirmed.length > 0) words.push(`NOT as asked when read back: ${namesOf(oncePerElement(notConfirmed))}`)
  if (leftOutRows.length > 0) words.push(`left out by the person and NOT changed: ${namesOf(oncePerElement(leftOutRows))}`)
  if (alsoChanged.length > 0) words.push(`changed along with it, unannounced: ${namesOf(oncePerElement(alsoChanged))}`)
  if (updatedZones.length > 0) words.push(`${updatedZones.length} zone(s) beside it updated along with it: nothing left to do there`)
  if (zonesFollow) words.push(`${outdatedZones.length} zone(s) beside it are being updated right now: nothing to do there`)
  else if (outdatedZones.length > 0) words.push(`${outdatedZones.length} zone(s) could NOT be updated along with it and still have their old outline: ${zoneNames(outdatedZones)}`)
  return words
}

const said = (outcome: CadChangeOutcome | null): string[] => (outcome?.error ? [outcome.error.message] : [])

function standing(change: DecidedChange, revert: DecidedChange | undefined): string[] {
  switch (change.status) {
    case 'previewed':
      if (change.changes.length === 0) return ['nothing to change: the model already says so']
      return change.outcome?.error
        ? ['NOT applied: the person tried, and it still waits for another click', ...said(change.outcome)]
        : ['NOT applied: waits for the person']
    case 'superseded':
      return [`NOT applied: replaced by the newer preview ${change.supersededBy}`]
    case 'dismissed':
      return ['NOT applied: dismissed by the person']
    case 'withdrawn':
      return ['NOT applied: you withdrew it before the person decided']
    case 'applying':
      return ['being written right now']
    case 'refused':
      return ['NOT applied: refused, nothing was changed', ...said(change.outcome)]
    case 'unknown':
      return ['UNKNOWN whether it was written: read the elements before you say anything about them', ...said(change.outcome)]
    case 'applied':
      break
  }
  if (revert?.status === 'applied') return [`applied, then TAKEN BACK ${revert.decidedThrough === 'mode' ? 'at once by the platform, because it came out otherwise than announced' : 'by the person'}: the elements have their former values again`]
  const takingBack =
    revert?.status === 'applying'
      ? ['being taken back right now']
      : revert?.status === 'unknown'
        ? ['it was to be taken back, and it is UNKNOWN whether that was written: read the elements first']
        : []
  return [...appliedWords(change), ...takingBack]
}

export const changeFact = (change: DecidedChange, revert?: DecidedChange): string =>
  [change.id, `"${change.title}"`, ...standing(change, revert)].join(' · ')
