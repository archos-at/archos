export interface Guideline {
  readonly fileName: string
  readonly title: string
}

const plain = (text: string): string => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
const wordsOf = (text: string): string[] => plain(text).split(/[^\p{L}\p{N}.]+/u).filter(Boolean)

/** The files of the base knowledge whose name holds every word asked for, each as the start of one of its own; the shortest name first. */
export function guidelinesNamed(files: readonly { fileName: string; state: string; displayTitle?: string | null }[], query: string, limit: number): Guideline[] {
  const asked = wordsOf(query)
  if (asked.length === 0) return []
  return files
    .filter(({ state }) => state !== 'removed')
    .map(({ fileName, displayTitle }) => ({ fileName, title: displayTitle?.trim() || fileName }))
    .filter(({ fileName, title }) => {
      const held = wordsOf(`${title} ${fileName}`)
      return asked.every((word) => held.some((other) => other.startsWith(word)))
    })
    .sort((one, other) => one.title.length - other.title.length || one.title.localeCompare(other.title))
    .slice(0, limit)
}
