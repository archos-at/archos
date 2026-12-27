import 'server-only'
import { binEntryRuns } from '@/lib/db/schema/bin-entry-runs'
import { runStore } from '@/lib/projects/run-store'
import { BIN_ENTRY_RUN_LIFECYCLE } from './types'

export const {
  insertRun: insertBinEntryRun,
  findRun: findBinEntryRun,
  updateRun: updateBinEntryRun,
  failStalledRun: failStalledBinEntryRun,
} = runStore(binEntryRuns, BIN_ENTRY_RUN_LIFECYCLE)
