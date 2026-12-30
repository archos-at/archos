import 'server-only'
import { BadRequestError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { isProjectSetupWindowEnabled } from '@/lib/authz/feature-flags'
import { isVlmConfigured } from '@/lib/documents/vlm-capability'
import { uploadExtensionOf } from '@/shared/config/file-upload'
import { PROJECT_ONLY_EXTENSIONS } from '@/shared/config/project-formats'
import { acceptedTypesForFlags } from './accepted-types'

export async function assertUploadTypeAllowed(
  session: AuthorizedSession,
  filename: string,
  projectId?: string | null
): Promise<void> {
  const read = acceptedTypesForFlags(session, await isVlmConfigured())
  const allowed: string[] = projectId && isProjectSetupWindowEnabled(session) ? [...read, ...PROJECT_ONLY_EXTENSIONS] : [...read]
  const ext = uploadExtensionOf(filename)
  if (!ext || !allowed.includes(ext)) {
    throw new BadRequestError(`File type "${ext || 'unknown'}" is not permitted`, {
      reason: 'file_type',
      extension: ext || null,
      accepted: allowed,
    })
  }
}
