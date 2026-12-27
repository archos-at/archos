import { NextResponse } from 'next/server'
import { apiRoute } from '@/lib/api/handler'
import { readMinutesBcf } from '@/lib/review-meetings/service'

type Params = { id: string; minutesId: string }

export const GET = apiRoute<Params>(
  async ({ session, params }) => {
    const bcf = await readMinutesBcf(session, params.id, params.minutesId)
    return new NextResponse(new Uint8Array(bcf.bytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${bcf.filename}"`,
        'Cache-Control': 'no-store',
      },
    })
  },
  { authz: { enforcedBy: 'readMinutesBcf -> readMinutes -> getAccessibleDocument (read)' } }
)
