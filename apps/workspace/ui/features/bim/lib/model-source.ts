const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04]

export function looksLikeArchive(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && ZIP_MAGIC.every((byte, index) => bytes[index] === byte)
}

const GZIP_MAGIC = [0x1f, 0x8b]

export function looksGzipped(bytes: Uint8Array): boolean {
  return bytes.length >= 2 && GZIP_MAGIC.every((byte, index) => bytes[index] === byte)
}

async function gunzipped(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

export async function unwrapModelSource(bytes: Uint8Array): Promise<Uint8Array> {
  if (looksGzipped(bytes)) return gunzipped(bytes).catch(() => bytes)
  if (!looksLikeArchive(bytes)) return bytes
  try {
    const { unwrapIfcZip } = await import('@ifc-lite/parser')
    const buffer = bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength
    ) as ArrayBuffer
    return new Uint8Array(await unwrapIfcZip(buffer))
  } catch {
    return bytes
  }
}
