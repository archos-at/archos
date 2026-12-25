import 'server-only'
import { documentMoveRuns } from '@/lib/db/schema/document-move-runs'
import { runStore } from '@/lib/projects/run-store'
import { DOCUMENT_MOVE_RUN_LIFECYCLE } from './types'

export {
  findBinCandidates,
  findFolderCandidates,
  type BinCandidate,
  type FolderCandidate,
} from '@/lib/projects/document-bin-runs/repository'

export const {
  insertRun: insertDocumentMoveRun,
  findRun: findDocumentMoveRun,
  updateRun: updateDocumentMoveRun,
  failStalledRun: failStalledDocumentMoveRun,
} = runStore(documentMoveRuns, DOCUMENT_MOVE_RUN_LIFECYCLE)
