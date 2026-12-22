/** What tells a shaft, parapet or stairwell wall from the facade around it, before a change gives them all one build. */
export const COMPOSITE = 'Construction_CompositeName'
export const THICKNESS = 'General_Thickness'

export const UNLIKE = ['no_composite', 'other_name_and_thickness'] as const
export type Unlike = (typeof UNLIKE)[number]

export interface Built {
  guid: string
  type: string | null
  elementId: string | null
  composite: string | null
  thickness: number | null
}

const LEAST_TO_COMPARE = 3

const lettersOf = (elementId: string | null): string => (elementId ?? '').split(/\d/, 1)[0].replace(/^[ _.-]+|[ _.-]+$/g, '')
const inMillimetres = (thickness: number | null): number | null => (thickness === null ? null : Math.round(thickness * 1000))

function usual<T>(values: readonly T[]): T | undefined {
  const counted = new Map<T, number>()
  for (const value of values) counted.set(value, (counted.get(value) ?? 0) + 1)
  return [...counted].find(([, count]) => count * 2 > values.length)?.[0]
}

const differs = <T>(value: T, common: T | undefined): boolean => common !== undefined && value !== common

function unlikeInOneType(ones: readonly Built[]): [string, Unlike][] {
  if (ones.length < LEAST_TO_COMPARE) return []
  const mostAreComposites = usual(ones.map(({ composite }) => composite !== null)) === true
  const comparable = mostAreComposites ? ones.filter(({ composite }) => composite !== null) : ones
  const letters = usual(comparable.map(({ elementId }) => lettersOf(elementId)))
  const thickness = usual(comparable.map((one) => inMillimetres(one.thickness)))
  return ones.flatMap((one): [string, Unlike][] => {
    if (mostAreComposites && one.composite === null) return [[one.guid, 'no_composite']]
    const isNamedAndBuiltApart = differs(lettersOf(one.elementId), letters) && differs(inMillimetres(one.thickness), thickness)
    return isNamedAndBuiltApart ? [[one.guid, 'other_name_and_thickness']] : []
  })
}

export function unlikeOnes(ones: readonly Built[]): ReadonlyMap<string, Unlike> {
  const types = new Set(ones.map(({ type }) => type))
  return new Map([...types].flatMap((type) => unlikeInOneType(ones.filter((one) => one.type === type))))
}
