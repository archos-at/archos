import { protectedResourceMetadataResponse } from '@/lib/agent-api/mcp-config'

export const GET = (request: Request): Response => protectedResourceMetadataResponse('a2a', request)
