const fold = (text: string): string => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('de')

export function matchesEveryWord(fields: readonly (string | null | undefined)[], query: string): boolean {
  return wordsMissingIn(fields, query).length === 0
}

/** The words of the query, as typed, that none of these fields holds. */
export function wordsMissingIn(fields: readonly (string | null | undefined)[], query: string): string[] {
  const haystack = fold(fields.filter(Boolean).join(' '))
  return query.split(/\s+/).filter((word) => word !== '' && !haystack.includes(fold(word)))
}
