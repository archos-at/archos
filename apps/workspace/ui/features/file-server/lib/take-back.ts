import { fetchDocumentBinRun, restoreDocumentBinRun, startDocumentBinRun } from '@/lib/projects/document-bin-runs/client'
import { DOCUMENT_BIN_RUN_MAX, isBinRunWorking, type DocumentBinRunView } from '@/lib/projects/document-bin-runs/types'
import { followRun } from '@/lib/projects/follow-run'
import { inPool } from '@/lib/utils/in-pool'

const RUNS_AT_ONCE = 4

const inTurns = (documentIds: readonly string[]): (readonly string[])[] =>
  Array.from({ length: Math.ceil(documentIds.length / DOCUMENT_BIN_RUN_MAX) }, (_, turn) => documentIds.slice(turn * DOCUMENT_BIN_RUN_MAX, (turn + 1) * DOCUMENT_BIN_RUN_MAX))

/** One that cannot be started or followed counts for nothing; the others go on. */
async function toTheEnd<Asked>(asked: readonly Asked[], start: (one: Asked) => Promise<DocumentBinRunView>): Promise<DocumentBinRunView[]> {
  const started = await inPool(asked, RUNS_AT_ONCE, (one) => start(one).catch(() => null))
  const ended = await inPool(started.filter((run) => run !== null), RUNS_AT_ONCE, (run) => followRun(run, { isWorking: isBinRunWorking, read: fetchDocumentBinRun }).catch(() => null))
  return ended.filter((run) => run !== null)
}

/** Every group lies in one project. All of them are under way before the first is waited for, so that leaving the page stops none. */
export const binCopies = (groups: readonly (readonly string[])[]): Promise<DocumentBinRunView[]> => toTheEnd(groups.flatMap(inTurns), (documentIds) => startDocumentBinRun(documentIds))

export const restoreCopies = (runs: readonly DocumentBinRunView[]): Promise<DocumentBinRunView[]> => toTheEnd(runs, ({ id }) => restoreDocumentBinRun(id))

/** Puts copies into the bin, where they can still be restored. Answers which of them are there. */
export const takeBack = async (documentIds: readonly string[]): Promise<ReadonlySet<string>> => new Set((await binCopies([documentIds])).flatMap(({ binned }) => binned))
