import { z } from 'zod'

const PERSON_ID = /^[A-Za-z0-9_-]{1,120}$/

export const cadChannelKey = (userId: string): string => `cad:${userId}`

export const parseCadChannelId = (id: string): { userId: string } | null => (PERSON_ID.test(id) ? { userId: id } : null)

export const cadTopic = (organizationId: string, userId: string): string => `rt:cad:${organizationId}:${userId}`

export const cadEventSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('cad.connection') }),
  z.object({ kind: z.literal('cad.selection') }),
  z.object({ kind: z.literal('cad.model') }),
  z.object({ kind: z.literal('cad.shown') }),
  z.object({ kind: z.literal('cad.change'), projectId: z.string(), changeId: z.string() }),
  z.object({ kind: z.literal('cad.check'), projectId: z.string() }),
  z.object({ kind: z.literal('cad.call'), callId: z.string() }),
])
export type CadEvent = z.infer<typeof cadEventSchema>
