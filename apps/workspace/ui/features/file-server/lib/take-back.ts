import { fetchDocumentBinRun, startDocumentBinRun } from '@/lib/projects/document-bin-runs/client'
import { DOCUMENT_BIN_RUN_MAX, isBinRunWorking } from '@/lib/projects/document-bin-runs/types'
import { followRun } from '@/lib/projects/follow-run'

async function binned(documentIds: readonly string[]): Promise<readonly string[]> {
  try {
    return (await followRun(await startDocumentBinRun(documentIds), { isWorking: isBinRunWorking, read: fetchDocumentBinRun })).binned
  } catch {
    return []
  }
}

/** Puts copies into the bin, where they can still be restored. Answers which of them are there. */
export async function takeBack(documentIds: readonly string[]): Promise<ReadonlySet<string>> {
  const turns = Array.from({ length: Math.ceil(documentIds.length / DOCUMENT_BIN_RUN_MAX) }, (_, turn) => documentIds.slice(turn * DOCUMENT_BIN_RUN_MAX, (turn + 1) * DOCUMENT_BIN_RUN_MAX))
  return new Set((await Promise.all(turns.map(binned))).flat())
}
