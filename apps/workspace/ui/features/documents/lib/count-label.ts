export function sentenceCase(words: string, locale: string): string {
  const said = words.trim().replace(/\s+/g, ' ')
  return said ? said.charAt(0).toLocaleUpperCase(locale) + said.slice(1) : said
}

export function countName({ kind, lookedFor, asked }: { kind: string | null; lookedFor: string | null; asked: string | null }): string | null {
  return [lookedFor, asked, kind].map((words) => words?.trim() ?? '').find(Boolean) ?? null
}
