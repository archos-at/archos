import { type RowLinking } from '../WorkList'
import { type LinkSelection, type WorkRound } from '../../../lib/work-list'
import { type BasisLine } from '../../../lib/derivation-basis'
import { type CardLink } from '../SourceCard'
import { type FanCard } from '../../../lib/retrieval-rounds'
import { type FileWork } from '../../../lib/file-work'

export const EDGE_STROKE = 'color-mix(in oklch, var(--foreground) 18%, transparent)'

export type FlowNodeType = 'framing' | 'round' | 'files' | 'sourceColumn' | 'findings'

export interface FlowNode {
  id: string
  type: FlowNodeType
  position: { x: number; y: number }
  data: Record<string, unknown>
}

export type FramingData = {
  label: string
  question?: string
  escalation?: string
}

export type SourceColumnData = {
  cards: ColumnSlot[]
  grouped: boolean
  groupLabel: string
  colW?: number
  live: boolean
  brief: boolean
  onSelect: (selection: LinkSelection | null) => void
  onToggleFold: (key: string) => void
}

export type ColumnSlot =
  | { type: 'card'; fan: FanCard; callIds: string[]; link?: CardLink }
  | {
      type: 'fold'
      key: string
      count: number
      names: string[]
      folded: FanCard[]
      live: boolean
      expanded: boolean
      receded: boolean
    }

export type FindingsData = {
  label: string
  pending?: boolean
  pendingNote?: string
  basis: Array<{ label: string; lines: BasisLine[]; open?: boolean }>
  compact: boolean
  truncation?: { before: string; step?: string; after: string; mono: boolean }
  limits?: { label: string; lines: Array<{ text: string; warn: boolean }> }
}

export type FilesData = {
  label: string
  step: number
  heading: string
  works: readonly FileWork[]
}

export type RoundData = {
  label: string
  step: number
  sub: string
  text: string
  actions: string[]
  calls?: WorkRound
  compact: boolean
  live: boolean
  everyStep: boolean
  stepOpen: boolean
  onStepOpenChange: (open: boolean) => void
  linking: RowLinking
  foldable: boolean
  folded: boolean
  foldSummary: string
  toggleLabel: string
  onToggle: () => void
}
