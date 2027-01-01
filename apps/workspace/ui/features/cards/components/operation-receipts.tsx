'use client'

import type { ComponentType, JSX } from 'react'
import { CALIBRATION_SET_OPERATION } from '@/lib/drawing-calibrations/operation'
import { isDrawnDesign } from '@/features/design-systems'
import { CAD_CHANGE_APPLY, CAD_PUBLISH } from '@/shared/cards/model-change'
import { TASK_CREATE_OPERATION, TASK_UPDATE_OPERATION } from '@/shared/cards/task-change'
import { CONNECTOR_CALL_OPERATION } from '@/shared/cards/connector-call'
import { CadChangeReceipt, CadPublishReceipt } from './CadProposalReceipts'
import { CalibrationReceipt } from './CalibrationProposalPreview'
import { DECISION_OPERATIONS } from '@/lib/project-decisions/operations'
import { ConnectorCallReceipt } from './ConnectorCallReceipt'
import { DecisionReceipt } from './DecisionReceipt'
import { DesignSystemProposalReceipt } from './DesignSystemProposalPreview'
import { OperationReceipt } from './ProposalReceipts'
import { TaskProposalReceipt } from './TaskProposalReceipt'

export interface OperationReceiptProps {
  proposalId: string
  title: string
  operation: string
  input: Record<string, unknown>
}

/** Proposals drawn as what they do; each is decided on its own press, never in „Alle übernehmen“. */
const OWN_RECEIPTS: Readonly<Record<string, ComponentType<OperationReceiptProps>>> = {
  [CAD_CHANGE_APPLY]: CadChangeReceipt,
  [CAD_PUBLISH]: CadPublishReceipt,
  [CALIBRATION_SET_OPERATION]: CalibrationReceipt,
  [CONNECTOR_CALL_OPERATION]: ConnectorCallReceipt,
  [TASK_CREATE_OPERATION]: TaskProposalReceipt,
  [TASK_UPDATE_OPERATION]: TaskProposalReceipt,
  ...Object.fromEntries(Object.values(DECISION_OPERATIONS).map((operation) => [operation, DecisionReceipt])),
}

const ownReceipt = (
  operation: string,
  input: Record<string, unknown>
): ComponentType<OperationReceiptProps> | undefined =>
  isDrawnDesign(operation, input) ? DesignSystemProposalReceipt : OWN_RECEIPTS[operation]

export const hasOwnReceipt = (operation: string, input: Record<string, unknown>): boolean =>
  ownReceipt(operation, input) !== undefined

export function OperationProposalReceipt(props: OperationReceiptProps): JSX.Element {
  const Receipt = ownReceipt(props.operation, props.input) ?? OperationReceipt
  return <Receipt {...props} />
}
