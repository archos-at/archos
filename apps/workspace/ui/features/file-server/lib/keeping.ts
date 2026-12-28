import type { KeptFile, KeptStatus } from '@/lib/file-server/wire'

export type KeptByStatus = Record<KeptStatus, readonly KeptFile[]>

export const byStatus = (files: readonly KeptFile[]): KeptByStatus => {
  const of = (status: KeptStatus): KeptFile[] => files.filter((file) => file.status === status)
  return { kept: of('kept'), new_version: of('new_version'), already_there: of('already_there'), failed: of('failed') }
}

const SENTENCES = [
  ['kept', 'place.kept'],
  ['new_version', 'place.keptNewer'],
  ['already_there', 'place.keptAlready'],
  ['failed', 'place.keptFailed'],
] as const satisfies readonly (readonly [KeptStatus, string])[]

export type KeptSentence = (typeof SENTENCES)[number][1]

/** One sentence for each thing that happened, the good news first. */
export function toldOf(files: readonly KeptFile[], say: (sentence: KeptSentence, about: { count: number; name: string }) => string): string {
  const parted = byStatus(files)
  return SENTENCES.flatMap(([status, sentence]) => {
    const some = parted[status]
    return some.length > 0 ? [say(sentence, { count: some.length, name: some[0].name })] : []
  }).join(' ')
}
