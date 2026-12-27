import { z } from 'zod'
import { pageQueryShape } from '@/lib/api/offset-page'

export const issueAssigneesQuerySchema = z.object(pageQueryShape)
