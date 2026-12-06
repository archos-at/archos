import { binEntryRunSchema, isBinEntryRunWorking, type BinEntryRunView, type StartBinEntryRun } from './types'

export const BIN_ENTRY_RUNS_PATH = '/api/documents/bin-entry-runs'
export const BIN_ENTRY_RUN_POLL_MS = 1500
const READ_FAILURES_TOLERATED = 5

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

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export async function followBinEntryRun(run: BinEntryRunView, wait: (ms: number) => Promise<void> = pause): Promise<BinEntryRunView> {
  let current = run
  let failures = 0
  while (isBinEntryRunWorking(current)) {
    await wait(BIN_ENTRY_RUN_POLL_MS)
    try {
      current = await fetchBinEntryRun(current.id)
      failures = 0
    } catch (error) {
      failures += 1
      if (failures > READ_FAILURES_TOLERATED) throw error
    }
  }
  return current
}
