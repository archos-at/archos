import { NextResponse } from 'next/server'
import { apiRoute } from '@/lib/api/handler'
import { exportAnswerDocument } from '@/lib/answer-export/service'

type Params = { id: string; messageId: string }

export const GET = apiRoute<Params>(
  async ({ session, params }) => {
    const document = await exportAnswerDocument(session, params.id, params.messageId)

    return new NextResponse(new Uint8Array(document.bytes), {
      status: 200,
      headers: {
        'Content-Type': document.mediaType,
        'Content-Disposition': `attachment; filename="${document.filename}"`,
        'Cache-Control': 'no-store',
      },
    })
  },
  { authz: { enforcedBy: 'exportAnswerDocument (requireResourceAccess on the conversation)' } }
)
