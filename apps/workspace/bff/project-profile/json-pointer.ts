export function encodePointerSegment(key: string): string {
  return key.replaceAll('~', '~0').replaceAll('/', '~1')
}

export function decodePointerSegment(segment: string): string {
  return segment.replaceAll('~1', '/').replaceAll('~0', '~')
}
