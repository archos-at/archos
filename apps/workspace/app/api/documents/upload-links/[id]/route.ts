import { publicApiRoute } from '@/lib/api/handler'
import { receiveLinkedUpload } from '@/lib/documents/upload-links'

type Params = { id: string }

export const PUT = publicApiRoute<Params>(async ({ request, params }) => receiveLinkedUpload(request, params.id), {
  anyOrigin: true,
  why:
    'Unauthenticated by necessity: an outside agent PUTs a file from its own disk with a plain HTTP client that holds no ' +
    'session or MCP token, and the file-drop view does so from its sandboxed frame in the person’s assistant. Authorization ' +
    'is the HMAC token on the URL, minted by mintUploadLink for a signed-in person and ' +
    'bound to org, user, staged file id, size, media type and a fifteen-minute expiry. The route only stores the exact ' +
    'number of bytes signed, once, under that person’s own upload home; filing them is document-upload, with the session.',
})

export const OPTIONS = publicApiRoute(
  async () =>
    new Response(null, {
      status: 204,
      headers: { 'Access-Control-Allow-Methods': 'PUT', 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Max-Age': '600' },
    }),
  {
    anyOrigin: true,
    why: 'A browser’s preflight before the PUT above. It carries no credential by specification, reads nothing and answers the same headers to everyone.',
  },
)
