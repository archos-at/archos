import { NextResponse } from 'next/server'
import { z } from 'zod'
import { actingReaderIsAgent } from '@/lib/agent-api/acting-session'
import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { noteRequestOf, writeMemoryNote } from '@/lib/memory-notes/service'

export const POST = apiRoute(
  async ({ session, request }) => {
    const raw = await parseJsonBody(request, z.unknown())
    const { body, status } = await writeMemoryNote(session, noteRequestOf(raw), actingReaderIsAgent())
    return NextResponse.json(body, { status })
  },
  {
    authz: {
      enforcedBy:
        'writeMemoryNote per scope: a project note through addProjectMemoryItem and addAgentProjectMemoryItem ' +
        '(requireProjectAccess project:memory:write); an organization or personal note is any member’s own, as in ' +
        '/api/organization/memory and /api/user/memory',
    },
  }
)
