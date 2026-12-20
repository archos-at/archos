import { apiRoute } from '@/lib/api/handler'
import { DOCUMENT_UPLOAD_LIMIT } from '@/lib/limits'
import { deleteDesignSystemFile, putDesignSystemFile } from '@/lib/document-design/manage'

type Params = { id: string; path: string | string[] }

const MANAGED =
  'the office’s system: authorize org:design-systems:manage; a project’s own: authorize project:view and project:manage on it'

const pathOf = (path: string | string[]): string => (Array.isArray(path) ? path.join('/') : path)

export const PUT = apiRoute<Params>(
  async ({ session, request, params }) => putDesignSystemFile(session, params.id, pathOf(params.path), request),
  { authz: { enforcedBy: `putDesignSystemFile (${MANAGED})` }, limits: { rule: DOCUMENT_UPLOAD_LIMIT } },
)

export const DELETE = apiRoute<Params>(
  async ({ session, params }) => deleteDesignSystemFile(session, params.id, pathOf(params.path)),
  { authz: { enforcedBy: `deleteDesignSystemFile (${MANAGED})` } },
)
