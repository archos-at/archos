import type { ReactNode } from 'react'
import type { DropInfo } from '@/features/documents/hooks/use-file-drag-drop'
import { SETUP_STEPS, type IntakeDecision, type IntakeView, type SetupStep } from '@/lib/project-intake/types'

export const SETUP_STEP_IDS = SETUP_STEPS
export type SetupStepId = SetupStep

export function isSetupStepId(value: unknown): value is SetupStepId {
  return typeof value === 'string' && (SETUP_STEP_IDS as readonly string[]).includes(value)
}

export interface SetupStepProps {
  view: IntakeView
  projectId: string
  busy: boolean
  canDecide: boolean
  canUpload: boolean
  uploading: boolean
  onDecide: (decisions: IntakeDecision[]) => Promise<boolean>
  onFiles: (files: File[], info?: DropInfo) => void
  onReread: () => void | Promise<void>
  onRefresh?: () => Promise<void>
  onNext?: () => void
  onGoTo: (step: SetupStepId) => void
}

export interface SetupStepSummary {
  id: SetupStepId
  note?: string
  open: boolean
}

export interface SetupStepSlots {
  children?: ReactNode
}
