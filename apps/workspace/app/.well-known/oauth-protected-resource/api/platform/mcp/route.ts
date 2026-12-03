import { protectedResourceMetadataResponse } from '@/lib/agent-api/mcp-config'

export const GET = (request: Request): Response => protectedResourceMetadataResponse('platform', request)
