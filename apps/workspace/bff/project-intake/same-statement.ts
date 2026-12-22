import { projectIntakeDefinitionV1 } from '@/lib/project-profile/intake-definition'
import type { ProfileAlternative } from '@/lib/project-profile/evidence-schema'
import type { ProjectPrimitiveValue, ProjectProfile } from '@/lib/project-profile/types'
import { houseKey, placeKey, streetKey } from '@/lib/site-resolution/normalize'
import { parseAddress, type ParsedAddress } from '@/lib/site-resolution/parse'
import { questionForKey } from './needs'
import { sameProfileValue } from './profile-edits'

const isAddress = (key: string): boolean => questionForKey(projectIntakeDefinitionV1, key)?.question.format === 'address'

const wordsOf = (text: string): string[] => text.split(/[\s,;]+/).map(placeKey).filter(Boolean).sort()

function agree(a: string | null, b: string | null, same: (left: string, right: string) => boolean): boolean {
  return a === null || b === null || same(a, b)
}

function samePlace(a: string, b: string): boolean {
  const [fewer, more] = [wordsOf(a), wordsOf(b)].sort((left, right) => left.length - right.length)
  return fewer.every((word) => more.includes(word))
}

const buildingOf = (address: ParsedAddress): string => houseKey(address.doorless ?? address.houseNumber)

function sameAddress(a: string, b: string): boolean {
  const [left, right] = [parseAddress(a), parseAddress(b)]
  if (!left || !right) return wordsOf(a).join(' ') === wordsOf(b).join(' ')
  return (
    streetKey(left.street) === streetKey(right.street) &&
    buildingOf(left) === buildingOf(right) &&
    agree(left.postcode, right.postcode, (one, other) => one === other) &&
    agree(left.place, right.place, samePlace) &&
    agree(left.statedCountry, right.statedCountry, (one, other) => one === other)
  )
}

function partsNamed(address: string): number {
  const parsed = parseAddress(address)
  return parsed ? [parsed.postcode, parsed.place, parsed.doorless].filter(Boolean).length : 0
}

export function sameStatement(key: string, a: ProjectPrimitiveValue, b: ProjectPrimitiveValue): boolean {
  if (sameProfileValue(a, b)) return true
  return typeof a === 'string' && typeof b === 'string' && isAddress(key) && sameAddress(a, b)
}

export function fullerStatement(key: string, held: ProjectPrimitiveValue, found: ProjectPrimitiveValue): ProjectPrimitiveValue {
  if (typeof held !== 'string' || typeof found !== 'string' || !isAddress(key)) return held
  return partsNamed(found) > partsNamed(held) ? found : held
}

/** Values recorded before two spellings counted as one stay in the profile; they are no contradiction either. */
export function contradictingAlternatives(
  key: string,
  entry: { value: ProjectPrimitiveValue; alternatives?: readonly ProfileAlternative[] }
): ProfileAlternative[] {
  const alternatives = [...(entry.alternatives ?? [])]
  return alternatives.every((alternative) => sameStatement(key, entry.value, alternative.value)) ? [] : alternatives
}

function settled<E extends { value: ProjectPrimitiveValue; alternatives?: readonly ProfileAlternative[] }>(
  entries: Record<string, E>
): Record<string, E> {
  let current = entries
  for (const [key, entry] of Object.entries(entries ?? {})) {
    if (!entry.alternatives?.length || contradictingAlternatives(key, entry).length > 0) continue
    current = { ...current, [key]: { ...entry, alternatives: [] } }
  }
  return current
}

/** The profile as a prompt may tell it: without the spellings that contradict nothing. The same object where there are none. */
export function withoutSettledSpellings(profile: ProjectProfile): ProjectProfile {
  const facts = settled(profile.facts)
  const assumptions = settled(profile.assumptions)
  if (facts === profile.facts && assumptions === profile.assumptions) return profile
  return { ...profile, facts, assumptions }
}
