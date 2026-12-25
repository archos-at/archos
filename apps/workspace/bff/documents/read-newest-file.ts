import 'server-only'
import { FileMissingError } from '@/lib/api/errors'

const MOST_READS = 3

/** A save forgets the file it replaces, so a missing file is looked for again as long as its row names another by now. */
export async function readNewestFile<Row extends { fileId: string | null }, Read>(find: () => Promise<Row>, read: (row: Row) => Promise<Read>): Promise<Read> {
  let row = await find()
  for (let reads = 1; ; reads += 1) {
    try {
      return await read(row)
    } catch (error) {
      if (!(error instanceof FileMissingError) || reads === MOST_READS) throw error
      const newer = await find()
      if (newer.fileId === row.fileId) throw error
      row = newer
    }
  }
}
