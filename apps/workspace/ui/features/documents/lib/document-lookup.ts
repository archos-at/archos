import { ByIdResolveError } from '@/lib/documents/by-id-client'
import { ByNameResolveError, type ByNameFetch, type ResolvedDocumentRow } from '@/lib/documents/by-name-client'
import { onDocumentsChanged } from '@/lib/documents/document-changes'

export interface LookedUp<Found> {
  project: Found
  officeShelf: Found
  error: boolean
}

interface LookupClient {
  project: (projectId: string, asked: readonly string[]) => Promise<ResolvedDocumentRow[]>
  officeShelf: (asked: readonly string[]) => Promise<ResolvedDocumentRow[]>
}

export interface DocumentLookup<Found> {
  resolve: (projectId: string | null, asked: readonly string[]) => Promise<Map<string, LookedUp<Found>>>
  reset: () => void
  setFetch: (run?: ByNameFetch) => void
}

interface Batch<Found> {
  asked: Map<string, string>
  settle: Map<string, Array<(result: LookedUp<Found>) => void>>
}

const SOFT_OFFICE_SHELF_STATUSES = new Set([403, 404])

const projectScope = (projectId: string | null): string => projectId ?? '__no-project__'

async function settled(
  request: Promise<ResolvedDocumentRow[]>,
  soft: ReadonlySet<number>
): Promise<{ rows: ResolvedDocumentRow[]; failed: boolean }> {
  try {
    return { rows: await request, failed: false }
  } catch (error) {
    const status = error instanceof ByIdResolveError || error instanceof ByNameResolveError ? error.status : 0
    return { rows: [], failed: !soft.has(status) }
  }
}

function groupByKey(
  rows: readonly ResolvedDocumentRow[],
  keyOf: (row: ResolvedDocumentRow) => string
): Map<string, ResolvedDocumentRow[]> {
  const grouped = new Map<string, ResolvedDocumentRow[]>()
  for (const row of rows) {
    const key = keyOf(row)
    grouped.set(key, [...(grouped.get(key) ?? []), row])
  }
  return grouped
}

export function createDocumentLookup<Found>({
  createClient,
  keyOf,
  keyOfRow,
  isAskable = () => true,
  pick,
}: {
  createClient: (run?: ByNameFetch) => LookupClient
  keyOf: (asked: string) => string
  keyOfRow: (row: ResolvedDocumentRow) => string
  isAskable?: (asked: string) => boolean
  pick: (rows: ResolvedDocumentRow[]) => Found
}): DocumentLookup<Found> {
  const cache = new Map<string, Promise<LookedUp<Found>>>()
  const pending = new Map<string, Batch<Found>>()
  let client = createClient()

  const flush = async (projectId: string | null): Promise<void> => {
    const scope = projectScope(projectId)
    const batch = pending.get(scope)
    pending.delete(scope)
    if (!batch) return
    const asked = [...batch.asked.values()]
    const [project, officeShelf] = await Promise.all([
      projectId ? settled(client.project(projectId, asked), new Set()) : { rows: [], failed: false },
      settled(client.officeShelf(asked), SOFT_OFFICE_SHELF_STATUSES),
    ])
    const projectByKey = groupByKey(project.rows, keyOfRow)
    const officeShelfByKey = groupByKey(officeShelf.rows, keyOfRow)
    const error = project.failed || officeShelf.failed
    for (const [key, resolvers] of batch.settle) {
      const result = { project: pick(projectByKey.get(key) ?? []), officeShelf: pick(officeShelfByKey.get(key) ?? []), error }
      for (const resolve of resolvers) resolve(result)
    }
  }

  const request = (projectId: string | null, asked: string, key: string): Promise<LookedUp<Found>> => {
    const scope = projectScope(projectId)
    const batch = pending.get(scope) ?? { asked: new Map(), settle: new Map() }
    if (!pending.has(scope)) {
      pending.set(scope, batch)
      queueMicrotask(() => void flush(projectId))
    }
    batch.asked.set(key, asked)
    return new Promise((resolve) => {
      batch.settle.set(key, [...(batch.settle.get(key) ?? []), resolve])
    })
  }

  const lookUp = (projectId: string | null, asked: string, key: string): Promise<LookedUp<Found>> => {
    const cacheKey = `${projectScope(projectId)}|${key}`
    const known = cache.get(cacheKey)
    if (known) return known
    const promise = request(projectId, asked, key)
    cache.set(cacheKey, promise)
    void promise.then((result) => {
      if (result.error && cache.get(cacheKey) === promise) cache.delete(cacheKey)
    })
    return promise
  }

  const reset = (): void => {
    cache.clear()
    pending.clear()
  }
  onDocumentsChanged(reset)

  return {
    resolve: async (projectId, asked) => {
      const wanted = [...new Set(asked.map((one) => one.trim()).filter(Boolean))]
      const entries = await Promise.all(
        wanted.map(async (one) => {
          const key = keyOf(one)
          if (!isAskable(one)) return [key, { project: pick([]), officeShelf: pick([]), error: false }] as const
          return [key, await lookUp(projectId, one, key)] as const
        })
      )
      return new Map(entries)
    },
    reset,
    setFetch: (run) => {
      client = createClient(run)
    },
  }
}
