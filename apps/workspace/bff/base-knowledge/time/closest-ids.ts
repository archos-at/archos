const PREFIX = /^[a-z]+:/

const bare = (id: string): string => id.toLowerCase().replace(PREFIX, '')

function distance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i]
    for (let j = 1; j <= b.length; j += 1)
      current[j] = Math.min(
        (previous[j] as number) + 1,
        (current[j - 1] as number) + 1,
        (previous[j - 1] as number) + (a[i - 1] === b[j - 1] ? 0 : 1)
      )
    previous = current
  }
  return previous[b.length] as number
}

const words = (id: string): string[] => id.split(/[^a-z0-9]+/).filter((word) => word !== '')

const within = (some: readonly string[], all: readonly string[]): boolean => some.every((word) => all.includes(word))

function closeness(asked: string, id: string): number | null {
  const wanted = bare(asked)
  const candidate = bare(id)
  if (wanted === '' || candidate === '') return null
  const apart = distance(wanted, candidate)
  const near = apart <= Math.max(2, Math.floor(candidate.length / 3))
  const shared = within(words(candidate), words(wanted)) || within(words(wanted), words(candidate))
  return near || shared ? apart : null
}

export function closestIds(asked: string, ids: readonly string[], most = 3): string[] {
  return ids
    .flatMap((id) => {
      const score = closeness(asked, id)
      return score === null || id === asked ? [] : [{ id, score }]
    })
    .sort((a, b) => a.score - b.score || a.id.localeCompare(b.id))
    .slice(0, most)
    .map((entry) => entry.id)
}
