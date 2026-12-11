import { NextResponse } from 'next/server'
import { apiRoute, parseQuery } from '@/lib/api/handler'
import { exportRooms } from '@/lib/document-rooms/service'
import { exportRoomsQuerySchema } from '@/lib/document-rooms/wire'
import { contentDisposition } from '@/lib/documents/content-disposition'

type Params = { id: string }

export const GET = apiRoute<Params>(
  async ({ session, request, params }) => {
    const file = await exportRooms(session, params.id, parseQuery(request, exportRoomsQuerySchema), request)
    return new NextResponse(new Uint8Array(file.bytes), {
      status: 200,
      headers: {
        'Content-Type': file.mediaType,
        'Content-Disposition': contentDisposition('attachment', file.filename),
        'Cache-Control': 'no-store',
      },
    })
  },
  { authz: { enforcedBy: 'exportRooms -> drawing-measure entitlement, getAccessibleDocument (read)' } }
)
