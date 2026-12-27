import { NextResponse } from 'next/server'
import { parseJsonBody } from '@/lib/api/handler'
import { platformApiRoute } from '@/lib/api/platform-handler'
import { PLATFORM_PERMISSIONS } from '@/lib/authz/permissions'
import { updateKnowledgeBaseDisplayTitle } from '@/lib/knowledge/service'
import { knowledgeDisplayTitleSchema } from '@/lib/platform/platform-wire'

export const PATCH = platformApiRoute<{ fileName: string }>(
  async ({ request, params }) => {
    const { fileName } = params
    const { display_title: title } = await parseJsonBody(request, knowledgeDisplayTitleSchema)
    const displayTitle = title?.trim() || null

    await updateKnowledgeBaseDisplayTitle(fileName, displayTitle)
    return NextResponse.json({ fileName, displayTitle })
  },
  { permission: PLATFORM_PERMISSIONS.knowledgeWrite }
)
