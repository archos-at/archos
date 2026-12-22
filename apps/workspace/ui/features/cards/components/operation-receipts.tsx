'use client'

import type { ComponentType, JSX } from 'react'
import { CALIBRATION_SET_OPERATION } from '@/lib/drawing-calibrations/operation'
import { CAD_CHANGE_APPLY, CAD_PUBLISH } from '@/shared/cards/model-change'
import { CadChangeReceipt, CadPublishReceipt } from './CadProposalReceipts'
import { CalibrationReceipt } from './CalibrationProposalPreview'
import { DesignSystemProposalReceipt } from './DesignSystemProposalPreview'
import { OperationReceipt } from './ProposalReceipts'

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
  'design-system-create': DesignSystemProposalReceipt,
  'design-system-update': DesignSystemProposalReceipt,
}

export const hasOwnReceipt = (operation: string): boolean => Object.hasOwn(OWN_RECEIPTS, operation)

export function OperationProposalReceipt(props: OperationReceiptProps): JSX.Element {
  const Receipt = OWN_RECEIPTS[props.operation] ?? OperationReceipt
  return <Receipt {...props} />
}
