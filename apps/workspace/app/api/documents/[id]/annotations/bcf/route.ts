import { NextResponse } from 'next/server'
import { BadRequestError, PayloadTooLargeError } from '@/lib/api/errors'
import { apiRoute, parseFormData, parseQuery } from '@/lib/api/handler'
import { bcfExportQuerySchema, exportAnnotationsBcf } from '@/lib/annotations/bcf-export'
import { importAnnotationsBcf, MAX_BCF_UPLOAD_BYTES } from '@/lib/annotations/bcf-import'
import type { BcfSource } from '@/lib/annotations/bcf-source'
import { contentDisposition } from '@/lib/documents/content-disposition'

type Params = { id: string }

export const GET = apiRoute<Params>(
  async ({ session, params, request }) => {
    const file = await exportAnnotationsBcf(session, params.id, parseQuery(request, bcfExportQuerySchema), request)
    return new NextResponse(new Uint8Array(file.bytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': contentDisposition('attachment', file.filename),
        'Cache-Control': 'no-store',
        'X-Bcf-Topics': String(file.topics),
      },
    })
  },
  { authz: { enforcedBy: 'exportAnnotationsBcf -> getAccessibleDocument (read)' } }
)

async function bcfSourceOf(request: Request): Promise<BcfSource> {
  const form = await parseFormData(request)
  const part = form.get('file')
  const field = form.get('sourceDocumentId')
  const sourceDocumentId = typeof field === 'string' ? field.trim() : ''
  if ((part instanceof File) === (sourceDocumentId !== '')) {
    throw new BadRequestError('Send either a `file`, the .bcf or .bcfzip, or a `sourceDocumentId`, a BCF document of the model’s project.')
  }
  if (!(part instanceof File)) return { sourceDocumentId }
  if (part.size > MAX_BCF_UPLOAD_BYTES) throw new PayloadTooLargeError(MAX_BCF_UPLOAD_BYTES)
  return { name: part.name, bytes: new Uint8Array(await part.arrayBuffer()) }
}

export const POST = apiRoute<Params>(
  async ({ session, params, request }) => importAnnotationsBcf(session, params.id, await bcfSourceOf(request), request),
  {
    authz: {
      enforcedBy:
        'importAnnotationsBcf -> requireWritableDocument (project:documents:write); a sourceDocumentId -> getAccessibleDocument (read)',
    },
  }
)
