import { fetchDocumentBinRun, startDocumentBinRun } from '@/lib/projects/document-bin-runs/client'
import { isBinRunWorking } from '@/lib/projects/document-bin-runs/types'
import { followRun } from '@/lib/projects/follow-run'

/** Puts copies into the bin, where they can still be restored. Answers which of them are there. */
export async function takeBack(documentIds: readonly string[]): Promise<ReadonlySet<string>> {
  try {
    const run = await followRun(await startDocumentBinRun(documentIds), { isWorking: isBinRunWorking, read: fetchDocumentBinRun })
    return new Set(run.binned)
  } catch {
    return new Set()
  }
}
