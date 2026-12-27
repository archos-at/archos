/** A request whose body errors once it grows past `maxBytes`, so a form is never read whole before it is refused. */
export function boundedRequest(request: Request, maxBytes: number): Request {
  if (!request.body) return request
  let read = 0
  const body = request.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        read += chunk.byteLength
        if (read > maxBytes) controller.error(new TypeError('request body exceeds its bound'))
        else controller.enqueue(chunk)
      },
    })
  )
  return new Request(request.url, { method: request.method, headers: request.headers, body, duplex: 'half' } as RequestInit)
}
