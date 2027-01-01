import 'server-only'
import { NotFoundError, ServiceUnavailableError } from '@/lib/api/errors'
import { releases as cad } from '@/lib/cad/release'
import { contentDisposition } from '@/lib/documents/content-disposition'
import { releases as fileServer } from '@/lib/file-server/release'
import { RELEASE_FILE_LIMIT } from '@/lib/limits/catalog'
import { enforceLimit } from '@/lib/limits/enforce'
import { RELEASE_PRODUCTS, type FileWanted } from '@/lib/signed-release/origin'
import { proven, type ReleaseArtifact, type ReleaseEnvelope, type ReleaseSource, type SignedRelease } from '@/lib/signed-release/release'

type Release = SignedRelease<{ artifacts: readonly ReleaseArtifact[] }>
const RELEASES: Record<(typeof RELEASE_PRODUCTS)[number], { currentRelease: (source?: ReleaseSource) => Promise<Release | null> }> = {
  cad,
  'file-server': fileServer,
}

const NOTHING_HERE = 'There is no such file.'
const NOT_NOW = 'The file could not be fetched just now. Try again shortly.'

const envelopeAnswer = (envelope: ReleaseEnvelope): Response =>
  Response.json(envelope, { headers: { 'Cache-Control': 'public, max-age=60' } })

/** What arrives has to be what the signed release names: its size before the first byte, its hash before the last. */
function fileAnswer(answer: Response, artifact: ReleaseArtifact): Response | null {
  const length = answer.headers.get('content-length')
  const headers = new Headers({
    'Content-Type': 'application/octet-stream',
    'Content-Disposition': contentDisposition('attachment', artifact.file),
    'Cache-Control': 'public, max-age=3600',
    'Accept-Ranges': 'bytes',
    'X-Content-Type-Options': 'nosniff',
  })
  if (answer.status === 416) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${artifact.bytes}` } })
  if (!answer.body) return null
  if (answer.status === 206) {
    const range = answer.headers.get('content-range')
    if (!range?.endsWith(`/${artifact.bytes}`) || !length) return null
    headers.set('Content-Range', range)
    headers.set('Content-Length', length)
    return new Response(answer.body, { status: 206, headers })
  }
  if (answer.status !== 200 || (length !== null && Number(length) !== artifact.bytes)) return null
  headers.set('Content-Length', String(artifact.bytes))
  return new Response(answer.body.pipeThrough(proven(artifact)), { headers })
}

/** `release.json` or a file it names by exactly this name: nothing else of the request but `Range` reaches the origin. */
export async function releaseDownload(product: string, name: string, wanted: FileWanted = {}, source?: ReleaseSource): Promise<Response> {
  const known = RELEASE_PRODUCTS.find((one) => one === product)
  const release = known ? await RELEASES[known].currentRelease(source) : null
  if (!release?.served) throw new NotFoundError(NOTHING_HERE)
  if (name === 'release.json') return envelopeAnswer(release.envelope)
  const artifact = release.manifest.artifacts.find((one) => one.file === name)
  if (!artifact) throw new NotFoundError(NOTHING_HERE)
  await enforceLimit(RELEASE_FILE_LIMIT, 'deployment')
  const answer = await release.file(artifact.file, wanted).catch(() => null)
  const handed = answer && fileAnswer(answer, artifact)
  if (handed) return handed
  await answer?.body?.cancel().catch(() => undefined)
  throw new ServiceUnavailableError(NOT_NOW)
}
