import type { BimSubjectReadings } from './reading-types'
import type { BimHeader } from './types'

/** What a file written from the open model does not say, so that a missing value is not taken for an answer. */
const NEVER_CARRIED = ['openingSizes', 'grossQuantities', 'libraryPartParameters', 'classifications', 'georeference', 'doorSwing'] as const
export const NOT_CARRIED = [...NEVER_CARRIED, 'hiddenLayers'] as const
export type NotCarried = (typeof NOT_CARRIED)[number]

const MARK = /^Option \[NotCarried: ([A-Za-z, ]*)\]$/

export const notCarriedFrom = (frame: { hidden: readonly string[] }): readonly NotCarried[] => (frame.hidden.length > 0 ? NOT_CARRIED : NEVER_CARRIED)

export const notCarriedOption = (left: readonly NotCarried[]): string => `Option [NotCarried: ${left.join(', ')}]`

export function notCarriedBy(header: Pick<BimHeader, 'description'> | null | undefined): NotCarried[] {
  const said = (header?.description ?? []).flatMap((line) => MARK.exec(line)?.[1].split(', ') ?? [])
  return NOT_CARRIED.filter((one) => said.includes(one))
}

const NAMES: Readonly<Record<NotCarried, readonly string[]>> = {
  openingSizes: ['OverallWidth', 'OverallHeight', 'ClearWidth', 'ClearHeight', 'Width', 'Height'],
  grossQuantities: ['GrossFloorArea', 'GrossArea', 'GrossSideArea', 'GrossVolume', 'NetSideArea'],
  libraryPartParameters: [],
  classifications: [],
  georeference: [],
  doorSwing: ['OperationType'],
  hiddenLayers: [],
}

/** Whether a value under this name is missing because the file does not carry it, not because nobody entered it. */
export const isNotCarried = (left: readonly NotCarried[], path: string): boolean =>
  left.some((one) => NAMES[one].includes(path.slice(path.lastIndexOf('.') + 1)))

const READING = 'Dieser Stand kommt aus dem offenen Modell und überträgt diesen Wert nicht. Im CAD-Modell selbst nachsehen.'

/** An element that lacks a value the file never carries stays unread, but asks nobody to enter that value. */
export function askOnlyForCarried(results: readonly BimSubjectReadings[], left: readonly NotCarried[]): BimSubjectReadings[] {
  if (left.length === 0) return [...results]
  return results.map((result) => {
    const missing = result.missing.filter(({ path }) => !isNotCarried(left, path))
    const allMissingHere = result.missing.length > 0 && missing.length === 0
    return { ...result, missing, unknowns: allMissingHere ? result.unknowns.map((one) => ({ ...one, reading: READING })) : result.unknowns }
  })
}

const SAID_IN: Readonly<Record<NotCarried, string>> = {
  openingSizes: 'Maße von Türen und Fenstern',
  grossQuantities: 'Bruttoflächen und Bruttovolumen',
  libraryPartParameters: 'Parameter von Bibliothekselementen',
  classifications: 'Klassifikationen',
  georeference: 'Georeferenz',
  doorSwing: 'Aufschlagrichtung von Türen',
  hiddenLayers: 'Elemente auf ausgeblendeten Ebenen',
}

export const notCarriedCaveat = (left: readonly NotCarried[]): string | null =>
  left.length === 0
    ? null
    : `Dieser Stand wurde selbsttätig aus dem offenen CAD-Modell übernommen. Nicht enthalten sind: ${left.map((one) => SAID_IN[one]).join(', ')}. ` +
      'Fehlt davon etwas, ist das kein Befund über das Modell.'
