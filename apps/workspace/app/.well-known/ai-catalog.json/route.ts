import { aiCatalogResponse } from '@/lib/agent-api/server-card'

export const GET = (request: Request): Response => aiCatalogResponse(request)
