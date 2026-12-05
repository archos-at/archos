import { NextResponse } from 'next/server'
import { BadRequestError, PayloadTooLargeError } from '@/lib/api/errors'
import { apiRoute, parseFormData, parseQuery } from '@/lib/api/handler'
import { bcfExportQuerySchema, exportAnnotationsBcf } from '@/lib/annotations/bcf-export'
import { importAnnotationsBcf, MAX_BCF_UPLOAD_BYTES } from '@/lib/annotations/bcf-import'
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

export const POST = apiRoute<Params>(
  async ({ session, params, request }) => {
    const part = (await parseFormData(request)).get('file')
    if (!(part instanceof File)) throw new BadRequestError('The form needs a `file`: the .bcf or .bcfzip.')
    if (part.size > MAX_BCF_UPLOAD_BYTES) throw new PayloadTooLargeError(MAX_BCF_UPLOAD_BYTES)
    return importAnnotationsBcf(session, params.id, { name: part.name, bytes: new Uint8Array(await part.arrayBuffer()) }, request)
  },
  { authz: { enforcedBy: 'importAnnotationsBcf -> requireWritableDocument (project:documents:write)' } }
)
