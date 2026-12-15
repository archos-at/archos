import 'server-only'
import { BadRequestError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { DESIGN_FILE, README_FILE, type DesignJson } from '../compile'
import { DESIGN_SYSTEM_MAX_BYTES, PLATFORM_DEFAULT_ID, type DesignSystemImportInput } from '../design-system-wire'
import { platformDesignSystem } from '../resolve'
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
  readonly contentBase64: string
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
  const { bytes, slot, ...rest } = file
  return { ...rest, slot: slot ?? null, bytes: bytes.byteLength, contentBase64: Buffer.from(bytes).toString('base64') }
}

/** Proposes the office's design system from its own files over the brand default's, and saves nothing. */
export async function importDesignSystem(_session: AuthorizedSession, input: DesignSystemImportInput): Promise<DesignSystemImport> {
  const unreadable = input.files.filter((file) => !READABLE.includes(extensionOf(file.name)))
  if (unreadable.length > 0) {
    throw new BadRequestError(`The import reads ${READABLE.join(', ')}; not ${unreadable.map((file) => file.name).join(', ')}.`)
  }
  const decoded = input.files.map((file) => ({ name: file.name, bytes: new Uint8Array(Buffer.from(file.contentBase64, 'base64')) }))
  if (decoded.reduce((sum, file) => sum + file.bytes.byteLength, 0) > DESIGN_SYSTEM_MAX_BYTES) {
    throw new BadRequestError(`The files hold more than ${DESIGN_SYSTEM_MAX_BYTES} bytes together; send fewer.`)
  }
  const readings = await Promise.all(decoded.map((file) => read(file.name, file.bytes)))
  const brand = await platformDesignSystem()
  const text = (path: string) => Buffer.from(brand.files.get(path) ?? new Uint8Array()).toString('utf8')
  const proposal = propose({ design: JSON.parse(text(DESIGN_FILE)) as DesignJson, readme: text(README_FILE) }, readings)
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
