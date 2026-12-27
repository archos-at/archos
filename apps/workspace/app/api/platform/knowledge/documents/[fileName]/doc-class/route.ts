import { NextResponse } from 'next/server'
import { parseJsonBody } from '@/lib/api/handler'
import { platformApiRoute } from '@/lib/api/platform-handler'
import { PLATFORM_PERMISSIONS } from '@/lib/authz/permissions'
import { updateKnowledgeBaseDocClass } from '@/lib/knowledge/service'
import { knowledgeDocClassSchema } from '@/lib/platform/platform-wire'

export const PATCH = platformApiRoute<{ fileName: string }>(
  async ({ request, params }) => {
    const { fileName } = params
    const { doc_class: docClass } = await parseJsonBody(request, knowledgeDocClassSchema)

    await updateKnowledgeBaseDocClass(fileName, docClass)
    return NextResponse.json({ fileName, docClass })
  },
  { permission: PLATFORM_PERMISSIONS.knowledgeWrite }
)
