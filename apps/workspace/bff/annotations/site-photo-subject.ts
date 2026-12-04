const PHOTO_TYPES: ReadonlySet<string> = new Set(['image/jpeg', 'image/png', 'image/webp'])
const PHOTO_EXTENSIONS: ReadonlySet<string> = new Set(['jpg', 'jpeg', 'png', 'webp'])

export interface PhotoCandidate {
  contentType: string | null
  filename: string
}

function extensionOf(filename: string): string | null {
  const dot = filename.lastIndexOf('.')
  return dot > 0 ? filename.slice(dot + 1).toLowerCase() : null
}

export function isSitePhoto({ contentType, filename }: PhotoCandidate): boolean {
  if (!PHOTO_TYPES.has((contentType ?? '').toLowerCase())) return false
  const extension = extensionOf(filename)
  return extension === null || PHOTO_EXTENSIONS.has(extension)
}
