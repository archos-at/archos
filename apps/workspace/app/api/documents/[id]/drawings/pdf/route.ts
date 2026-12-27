import { NextResponse } from 'next/server'
import { apiRoute, parseQuery } from '@/lib/api/handler'
import { refuseLicensedFileForAgent } from '@/lib/base-knowledge/door-guard'
import { contentDisposition } from '@/lib/documents/content-disposition'
import { exportPlanDrawings } from '@/lib/plan-drawings/export'
import { drawingsPdfQuerySchema } from '@/lib/plan-drawings/wire'

type Params = { id: string }

export const GET = apiRoute<Params>(
  async ({ session, request, params }) => {
    await refuseLicensedFileForAgent(session, params.id)
    const file = await exportPlanDrawings(session, params.id, parseQuery(request, drawingsPdfQuerySchema))
    return new NextResponse(new Uint8Array(file.bytes), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': contentDisposition('attachment', file.filename),
        'Cache-Control': 'no-store',
      },
    })
  },
  { authz: { enforcedBy: 'exportPlanDrawings -> getAccessibleDocument (read); a version as mayReceiveVersionBytes allows, older plans only as loadRevisionLinks shows them' } }
)
