const INLINE_VERSION_CONTENT_TYPES: ReadonlySet<string> = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
])

export const servesVersionInline = (contentType: string | null | undefined): boolean =>
  INLINE_VERSION_CONTENT_TYPES.has((contentType ?? '').toLowerCase())
