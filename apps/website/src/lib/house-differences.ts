export type Fact = string | number | boolean | null | readonly Fact[]

export interface BuiltElement {
  kind: string
  facts: Record<string, Fact>
}

export type Elements = Record<string, BuiltElement>

export interface Difference {
  id: string
  facts: string[]
}

export interface Comparison {
  elements: number
  differences: Difference[]
}

const TOLERANCE = 0.015

function same(a: Fact | undefined, b: Fact | undefined): boolean {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < TOLERANCE
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((value, i) => same(value, b[i]))
  return (a ?? null) === (b ?? null)
}

export function compare(houses: readonly Elements[]): Comparison {
  const ids = [...new Set(houses.flatMap((house) => Object.keys(house)))]
  const differences = ids.flatMap((id): Difference[] => {
    const built = houses.map((house) => house[id])
    if (built.some((element) => element === undefined)) return [{ id, facts: ['present'] }]
    const [first, ...rest] = built
    const names = [...new Set(built.flatMap(({ facts }) => Object.keys(facts)))]
    const facts = names.filter((name) => rest.some((element) => !same(first.facts[name], element.facts[name])))
    return facts.length > 0 ? [{ id, facts }] : []
  })
  return { elements: ids.length, differences }
}
