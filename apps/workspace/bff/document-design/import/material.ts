import 'server-only'
import { UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { refuseLicensedFileForAgent } from '@/lib/base-knowledge/door-guard'
import { getAccessibleDocument } from '@/lib/documents/access'
import { deliveredFilename } from '@/lib/documents/agent-namespace'
import { composeDocumentName, documentDisplayName } from '@/lib/documents/display-name'
import { hasPassedScreening } from '@/lib/documents/document-reader'
import { storedFileOf } from '@/lib/documents/stored-copy'
import { recordDocumentAccess } from '@/lib/download-log/service'
import type { DesignSystemSentFile } from '../design-system-wire'

/** One file the import reads: `size` before its bytes are read, `handedOver` once the proposal built from it is answered. */
export interface Material {
  readonly name: string
  readonly size: number
  readonly documentId?: string
  bytes(): Promise<Uint8Array>
  handedOver(): Promise<void>
}

export function sentFile(file: DesignSystemSentFile): Material {
  const bytes = new Uint8Array(Buffer.from(file.contentBase64, 'base64'))
  return { name: file.name, size: bytes.byteLength, bytes: async () => bytes, handedOver: async () => undefined }
}

/** A stored document, read as its download is: the one access decision, the licence guard, and a download in the log. */
export async function storedDocument(session: AuthorizedSession, documentId: string): Promise<Material> {
  const document = await getAccessibleDocument(session, documentId)
  await refuseLicensedFileForAgent(session, document.id)
  const filename = deliveredFilename(document.filename)
  const name = composeDocumentName(documentDisplayName({ filename, displayName: document.displayName }), filename)
  if (!hasPassedScreening(document)) {
    throw new UnprocessableError(`The upload screening has not released ${name}; import it once it has.`, {
      documentId,
      reason: 'held',
    })
  }
  return {
    name,
    documentId: document.id,
    size: document.fileSize ?? 0,
    bytes: async () => new Uint8Array(await (await storedFileOf(document, name)).arrayBuffer()),
    handedOver: () => recordDocumentAccess(session, document, 'download'),
  }
}
