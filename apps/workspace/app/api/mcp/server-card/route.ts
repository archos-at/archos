import { serverCardResponse } from '@/lib/agent-api/server-card'

export const GET = (request: Request): Response => serverCardResponse(request)
