export function foldedName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '')
}

export function wordsOf(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word !== '')
}

function distance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let row = 1; row <= a.length; row += 1) {
    const current = [row]
    for (let column = 1; column <= b.length; column += 1) {
      const swap = (previous[column - 1] as number) + (a[row - 1] === b[column - 1] ? 0 : 1)
      current.push(Math.min(swap, (previous[column] as number) + 1, (current[column - 1] as number) + 1))
    }
    previous = current
  }
  return previous[b.length] as number
}

const NEGATED = /^(?:un|de|dis|in)/

const saysTheOpposite = (a: string, b: string): boolean => a.replace(NEGATED, '') === b || b.replace(NEGATED, '') === a

const only = (names: readonly string[]): string | undefined => (names.length === 1 ? names[0] : undefined)

const singular = (folded: string): string => folded.replace(/s$/, '')

export function nearName(given: string, names: readonly string[]): string | undefined {
  const folded = foldedName(given)
  if (folded === '') return undefined
  const same = names.filter((name) => foldedName(name) === folded)
  if (same.length > 0) return only(same)
  const plural = names.filter((name) => singular(foldedName(name)) === singular(folded))
  if (plural.length > 0) return only(plural)
  const allowed = folded.length >= 8 ? 2 : folded.length >= 4 ? 1 : 0
  return only(names.filter((name) => allowed > 0 && !saysTheOpposite(folded, foldedName(name)) && distance(folded, foldedName(name)) <= allowed))
}
