import { AGENT_KIND } from '@/lib/agent-kind'
import { PRODUCT_NAME } from '@/lib/brand'

export const NOBODY = { peerId: null, userId: '', name: PRODUCT_NAME, kind: AGENT_KIND } as const

export const isNobodysDoing = (actor: { userId: string }): boolean => actor.userId === NOBODY.userId
