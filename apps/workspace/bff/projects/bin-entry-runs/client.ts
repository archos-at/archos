import { followRun } from '../follow-run'
import { json } from '@/lib/api/json-client'
import { requestAs } from '@/lib/projects/run-client'
import { binEntryRunSchema, isBinEntryRunWorking, type BinEntryRunView, type StartBinEntryRun } from './types'

export const BIN_ENTRY_RUNS_PATH = '/api/documents/bin-entry-runs'

export function startBinEntryRun(input: StartBinEntryRun): Promise<BinEntryRunView> {
  return requestAs(binEntryRunSchema, BIN_ENTRY_RUNS_PATH, json('POST', input))
}

export function fetchBinEntryRun(runId: string): Promise<BinEntryRunView> {
  return requestAs(binEntryRunSchema, `${BIN_ENTRY_RUNS_PATH}/${encodeURIComponent(runId)}`)
}

export const followBinEntryRun = (run: BinEntryRunView): Promise<BinEntryRunView> =>
  followRun(run, { isWorking: isBinEntryRunWorking, read: fetchBinEntryRun })
