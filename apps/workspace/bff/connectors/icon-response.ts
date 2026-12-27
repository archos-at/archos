const ONE_HOUR = 60 * 60
const ONE_YEAR = 365 * 24 * ONE_HOUR

/** A picture somebody else drew, as an <img> may load it and nothing in it can run. `v` in the address names one version for good. */
export function iconResponse(request: Request, { image, type }: { image: Uint8Array; type: string }): Response {
  const versioned = new URL(request.url).searchParams.has('v')
  return new Response(Buffer.from(image), {
    headers: {
      'content-type': type,
      'cache-control': versioned ? `private, max-age=${ONE_YEAR}, immutable` : `private, max-age=${ONE_HOUR}`,
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      'x-content-type-options': 'nosniff',
    },
  })
}
