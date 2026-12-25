import { followRun } from '../follow-run'
import { binEntryRunSchema, isBinEntryRunWorking, type BinEntryRunView, type StartBinEntryRun } from './types'

export const BIN_ENTRY_RUNS_PATH = '/api/documents/bin-entry-runs'

export class BinEntryRunRequestError extends Error {
  constructor(readonly status: number) {
    super(`Request failed with ${status}`)
    this.name = 'BinEntryRunRequestError'
  }
}

async function requestRun(path: string, init?: RequestInit): Promise<BinEntryRunView> {
  const response = await fetch(path, init)
  if (!response.ok) throw new BinEntryRunRequestError(response.status)
  return binEntryRunSchema.parse(await response.json())
}

export function startBinEntryRun(input: StartBinEntryRun): Promise<BinEntryRunView> {
  return requestRun(BIN_ENTRY_RUNS_PATH, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  })
}

export function fetchBinEntryRun(runId: string): Promise<BinEntryRunView> {
  return requestRun(`${BIN_ENTRY_RUNS_PATH}/${encodeURIComponent(runId)}`)
}

export const followBinEntryRun = (run: BinEntryRunView): Promise<BinEntryRunView> =>
  followRun(run, { isWorking: isBinEntryRunWorking, read: fetchBinEntryRun })
