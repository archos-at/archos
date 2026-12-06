import { readFile } from 'node:fs/promises'
import path from 'node:path'

export async function GET(): Promise<Response> {
  if (process.env.NODE_ENV !== 'development') return new Response(null, { status: 404 })
  const bytes = await readFile(
    path.join(process.cwd(), 'tests/fixtures/ifc/sample-building-geometry.ifc')
  )
  return new Response(new Uint8Array(bytes), {
    headers: {
      'content-type': 'application/octet-stream',
      'content-length': String(bytes.byteLength),
    },
  })
}
