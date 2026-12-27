import { z } from 'zod'

/** What a platform operator may let their own agent do without asking each time. Everything else that asks keeps asking. */
export const HANDOVER_ACTS = ['fleet_settings', 'knowledge_publish', 'knowledge_approve'] as const
export type HandoverAct = (typeof HANDOVER_ACTS)[number]

export const handoverParamsSchema = z.object({ act: z.enum(HANDOVER_ACTS) })
export const handoverPutSchema = z.object({ handedOver: z.boolean() }).strict()

export interface HandoverView {
  act: HandoverAct
  handedOver: boolean
  since: string | null
}

export interface HandoversView {
  handovers: HandoverView[]
}
