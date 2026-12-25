import 'server-only'
import { EmptyFileError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { assertFileSizeAllowed } from '@/lib/storage/upload-limit'
import { assertWithinStorageQuota } from '@/lib/storage/service'
import { assertUploadNameAllowed, type NameGateResult } from '@/lib/upload-screening/service'
import { assertUploadTypeAllowed } from './upload-type'

interface AdmittedFile {
  filename: string
  size: number
  copiesStoredFile?: boolean
}

interface UploadAdmissionInput extends AdmittedFile {
  originPath: string | null
  folderPath?: string | null
  projectId?: string | null
  screeningRelease: boolean
  keepsStoredName?: boolean
}

export async function admitUpload(session: AuthorizedSession, input: UploadAdmissionInput): Promise<NameGateResult> {
  const nameGate = input.keepsStoredName
    ? { overridden: [] }
    : await assertUploadNameAllowed(
        session.organizationId,
        { filename: input.filename, originPath: input.originPath, folderPath: input.folderPath },
        input.screeningRelease,
        input.projectId,
      )
  await admitFileBeforeReading(session, input)
  await assertWithinStorageQuota(session.organizationId, input.size)
  return nameGate
}

export async function admitFileBeforeReading(session: AuthorizedSession, file: AdmittedFile): Promise<void> {
  await assertUploadTypeAllowed(session, file.filename)
  if (file.size === 0 && !file.copiesStoredFile) throw new EmptyFileError(file.filename)
  await assertFileSizeAllowed(session.organizationId, file.size, file.filename)
}
