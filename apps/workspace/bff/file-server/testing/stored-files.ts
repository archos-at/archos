import { createHash } from 'node:crypto'
import { FilesRefusal } from '@/lib/files/refusal'

interface Stored {
  bytes: Uint8Array<ArrayBuffer>
  home: string
  media: string
}

/** The file service in memory, as `@/lib/files/client` speaks to it. */
export function storedFiles() {
  const kept = new Map<string, Stored>()
  const at = (id: string): Stored => {
    const stored = kept.get(id)
    if (!stored) throw new FilesRefusal('bytes', 404, { error: 'no_such_file', message: 'gone' })
    return stored
  }
  const used = () => [...kept.values()].reduce((sum, { bytes }) => sum + bytes.length, 0)
  const put = (id: string, stored: Stored, limit?: number) => {
    if (limit !== undefined && used() + stored.bytes.length > limit) throw new FilesRefusal('upload', 507, { error: 'over_limit', message: 'full', used: used() })
    kept.set(id, stored)
    return { id, home: stored.home, media: stored.media, size: stored.bytes.length, sha256: createHash('sha256').update(stored.bytes).digest('hex') }
  }
  const files = {
    upload: async (_organizationId: string, id: string, { home, contentType, body, limit }: { home: string; contentType: string; body: BodyInit; limit?: number }) =>
      put(id, { bytes: new Uint8Array(await new Response(body).arrayBuffer()), home, media: contentType }, limit),
    copy: async (_organizationId: string, id: string, { from, home, limit }: { from: string; home: string; limit?: number }) => put(id, { ...at(from), home }, limit),
    bytes: async (_organizationId: string, id: string) => new Response(at(id).bytes),
    file: async (_organizationId: string, id: string) => {
      const stored = kept.get(id)
      return stored ? { id, home: stored.home, media: stored.media, size: stored.bytes.length, sha256: '' } : null
    },
    forgetFile: async (_organizationId: string, id: string) => void kept.delete(id),
    usage: async () => ({ bytes: used(), files: kept.size }),
  }
  return { files, staged: () => [...kept.values()].filter(({ home }) => home.startsWith('upload.')).length, holds: (id: string) => kept.has(id) }
}
