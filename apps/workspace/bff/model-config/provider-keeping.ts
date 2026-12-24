import type { ZdrCoverage } from './zdr-coverage'

export interface ZdrStanding {
  zdrOnly: boolean
  zdrApplicable: boolean | null
  zdrCoverage: ZdrCoverage | null
}

export type ProviderKeeping =
  | { kind: 'may-keep' }
  | { kind: 'keeps-nothing'; refusedFunctions: number }
  | { kind: 'unchecked' }

export function providerKeeping({ zdrOnly, zdrApplicable, zdrCoverage }: ZdrStanding): ProviderKeeping {
  if (!zdrOnly || zdrApplicable === false) return { kind: 'may-keep' }
  if (!zdrCoverage || zdrCoverage.status === 'unknown') return { kind: 'unchecked' }
  return { kind: 'keeps-nothing', refusedFunctions: new Set(zdrCoverage.blockedGroups.map(({ group }) => group)).size }
}
