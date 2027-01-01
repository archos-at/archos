import type { Translator } from '@/i18n'

const FIELDS = [
  'name',
  'title',
  'kind',
  'identifiers',
  'label',
  'issuer',
  'competenceTerritoryIds',
  'seatTerritoryId',
  'functionCodes',
  'territoryIds',
  'addressees',
  'parents',
  'issuedOn',
  'inForceFrom',
  'inForceTo',
  'validFrom',
  'validTo',
  'workId',
  'editionId',
  'form',
  'language',
  'licenceClass',
  'corpusFile',
  'aliases',
] as const

export const rank = (path: string): number => {
  const at = (FIELDS as readonly string[]).indexOf(path)
  return at < 0 ? FIELDS.length : at
}

export const fieldLabel = (t: Translator, path: string): string => (rank(path) < FIELDS.length ? t(`fields.${path}`) : path)
