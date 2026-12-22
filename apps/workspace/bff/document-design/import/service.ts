import 'server-only'
import { BadRequestError, UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { DESIGN_FILE, README_FILE, type DesignJson } from '../compile'
import { DESIGN_SYSTEM_MAX_BYTES, PLATFORM_DEFAULT_ID, type DesignSystemImportInput, type TakenFile } from '../design-system-wire'
import { platformDesignSystem } from '../resolve'
import { type Material, sentFile, storedDocument } from './material'
import { propose, type ProposedFace, type SlotSource } from './propose'
import { OFFICE_EXTENSIONS, readOfficeFile } from './read-office'
import { readPdfFile } from './read-pdf'
import type { FoundFile, Reading } from './reading'

export interface ImportedFile {
  readonly kind: FoundFile['kind']
  readonly path: string | null
  readonly slot: string | null
  readonly source: string
  readonly mediaType: string
  readonly bytes: number
  readonly family?: string
  readonly weight?: number
  readonly italic?: boolean
  readonly embedding?: FoundFile['embedding']
  readonly subset?: boolean
  /** Named for a stored document: a save takes the file by it (`fromDocuments`), so its bytes are not answered. */
  readonly documentId: string | null
  readonly contentBase64: string | null
}

export interface DesignSystemImport {
  readonly from: typeof PLATFORM_DEFAULT_ID
  readonly design: DesignJson
  readonly readme: string
  readonly sources: SlotSource[]
  readonly lifted: { slot: string; from: string; to: string }[]
  readonly faces: ProposedFace[]
  readonly files: ImportedFile[]
  readonly notes: string[]
}

const READABLE = [...OFFICE_EXTENSIONS, '.pdf']

function extensionOf(name: string): string {
  const at = name.lastIndexOf('.')
  return at === -1 ? '' : name.slice(at).toLowerCase()
}

async function read(name: string, bytes: Uint8Array): Promise<Reading> {
  return extensionOf(name) === '.pdf' ? readPdfFile(name, bytes) : readOfficeFile(name, bytes)
}

function asImported(file: FoundFile): ImportedFile {
  const { bytes, slot, documentId = null, ...rest } = file
  const contentBase64 = documentId ? null : Buffer.from(bytes).toString('base64')
  return { ...rest, slot: slot ?? null, bytes: bytes.byteLength, documentId, contentBase64 }
}

const tooMuch = () => new BadRequestError(`The files hold more than ${DESIGN_SYSTEM_MAX_BYTES} bytes together; send fewer.`)

const total = (sizes: readonly number[]) => sizes.reduce((sum, size) => sum + size, 0)

async function readMaterial(material: readonly Material[]): Promise<Reading[]> {
  const unreadable = material.filter((file) => !READABLE.includes(extensionOf(file.name)))
  if (unreadable.length > 0) {
    throw new BadRequestError(`The import reads ${READABLE.join(', ')}; not ${unreadable.map((file) => file.name).join(', ')}.`)
  }
  if (total(material.map((file) => file.size)) > DESIGN_SYSTEM_MAX_BYTES) throw tooMuch()
  const decoded = await Promise.all(material.map(async (file) => ({ ...file, bytes: await file.bytes() })))
  if (total(decoded.map((file) => file.bytes.byteLength)) > DESIGN_SYSTEM_MAX_BYTES) throw tooMuch()
  return Promise.all(
    decoded.map(async ({ name, bytes, documentId }) => {
      const reading = await read(name, bytes)
      return documentId ? { ...reading, files: reading.files.map((file) => ({ ...file, documentId })) } : reading
    }),
  )
}

/** The files a draft takes out of stored documents, found again by the reading that named them. */
export async function takenFiles(session: AuthorizedSession, taken: readonly TakenFile[]): Promise<Map<string, Uint8Array>> {
  const ids = [...new Set(taken.map((file) => file.documentId))]
  const material = await Promise.all(ids.map((id) => storedDocument(session, id)))
  const readings = await readMaterial(material)
  const files = new Map<string, Uint8Array>()
  const missing: string[] = []
  for (const { documentId, path } of taken) {
    const reading = readings[ids.indexOf(documentId)]
    const found = reading.files.find((file) => file.path === path)
    if (found) files.set(path, found.bytes)
    else missing.push(`fromDocuments: ${reading.file} holds no ${path}; it holds ${reading.files.flatMap((file) => file.path ?? []).join(', ') || 'no file a design system takes'}`)
  }
  if (missing.length > 0) throw new UnprocessableError('A named document does not hold the file taken from it; nothing was saved.', { problems: missing })
  await Promise.all(material.map((file) => file.handedOver()))
  return files
}

/** Proposes the office's design system from its own files, sent or stored, over the brand default's, and saves nothing. */
export async function importDesignSystem(session: AuthorizedSession, input: DesignSystemImportInput): Promise<DesignSystemImport> {
  const material: Material[] = await Promise.all(
    input.files.map(async (file) => ('documentId' in file ? storedDocument(session, file.documentId) : sentFile(file))),
  )
  const readings = await readMaterial(material)
  const brand = await platformDesignSystem()
  const text = (path: string) => Buffer.from(brand.files.get(path) ?? new Uint8Array()).toString('utf8')
  const proposal = propose({ design: JSON.parse(text(DESIGN_FILE)) as DesignJson, readme: text(README_FILE) }, readings)
  await Promise.all(material.map((file) => file.handedOver()))
  return {
    from: PLATFORM_DEFAULT_ID,
    design: proposal.design,
    readme: proposal.readme,
    sources: proposal.sources,
    lifted: proposal.lifted,
    faces: proposal.faces,
    files: proposal.files.map(asImported),
    notes: proposal.notes,
  }
}
