import type { RunLedger, RunLedgerDoc } from '@/lib/runs/run-ledger-types'

export interface RunBlockReview {
  decision: 'accepted' | 'rejected'
  reason?: string | null
}

export interface RunBlockProps {
  ledger: RunLedger
  title?: string | null
  projectId?: string | null
  reportShownAbove?: boolean
  review?: RunBlockReview | null
  onCancel?: (() => void | Promise<void>) | null
  onOpenDocument?: ((doc: RunLedgerDoc) => void) | null
}
