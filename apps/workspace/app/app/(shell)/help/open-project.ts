import 'server-only'
import { cookies } from 'next/headers'
import { LAST_PLACE_COOKIE, safeDecode } from '@/components/shell/landing'
import { projectIdFromPathname } from '@/components/shell/org-sections'
import { PERSONAL_CHAT_PATH } from '@/components/shell/rail-mode'
import type { AuthorizedSession } from '@/lib/auth/types'
import { requireProjectAccess } from '@/lib/authz/projects'
import { ApiError } from '@/lib/api/errors'

/** The project the reader came from, while they may still open it. */
export async function openProjectId(session: AuthorizedSession): Promise<string | null> {
  const lastPlace = (await cookies()).get(LAST_PLACE_COOKIE)?.value
  const projectId = lastPlace ? projectIdFromPathname(safeDecode(lastPlace) ?? '') : null
  if (!projectId) return null
  try {
    await requireProjectAccess(session, projectId, 'project:view')
    return projectId
  } catch (error) {
    if (error instanceof ApiError) return null
    throw error
  }
}

export function chatWith(question: string, projectId: string | null): string {
  const chat = projectId ? `/app/projects/${encodeURIComponent(projectId)}/chat` : PERSONAL_CHAT_PATH
  return `${chat}?${new URLSearchParams({ new: '1', ask: question }).toString()}`
}
