import { z } from 'zod'
import type { AuthorizedSession } from '@/lib/auth/types'

export const requesterSchema = z.object({
  userId: z.string().min(1),
  email: z.string(),
})
export type JobRequester = z.infer<typeof requesterSchema>

export function requesterOf(session: AuthorizedSession): JobRequester {
  return { userId: session.userId, email: session.email }
}
