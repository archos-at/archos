import { ByIdResolveError, type DocumentByIdClient } from '@/lib/documents/by-id-client'
import { ByNameResolveError, type ByNameFetch, type DocumentByNameClient, type ResolvedDocumentRow } from '@/lib/documents/by-name-client'
import { onDocumentsChanged } from '@/lib/documents/document-changes'

export interface FoundDocuments {
  project: ResolvedDocumentRow[]
  officeShelf: ResolvedDocumentRow[]
  error: boolean
}

interface PendingBatch {
  terms: Map<string, string>
  settle: Map<string, Array<(found: FoundDocuments) => void>>
}

const SOFT_OFFICE_SHELF_STATUSES: ReadonlySet<number> = new Set([403, 404])

const projectScope = (projectId: string | null): string => projectId ?? '__no-project__'

async function settled(
  request: Promise<ResolvedDocumentRow[]>,
  soft: ReadonlySet<number>
): Promise<{ rows: ResolvedDocumentRow[]; failed: boolean }> {
  try {
    return { rows: await request, failed: false }
  } catch (error) {
    const status = error instanceof ByNameResolveError || error instanceof ByIdResolveError ? error.status : 0
    return { rows: [], failed: !soft.has(status) }
  }
}

function groupBy(rows: ResolvedDocumentRow[], keyOf: (row: ResolvedDocumentRow) => string): Map<string, ResolvedDocumentRow[]> {
  const grouped = new Map<string, ResolvedDocumentRow[]>()
  for (const row of rows) grouped.set(keyOf(row), [...(grouped.get(keyOf(row)) ?? []), row])
  return grouped
}

/** Asks the project and the office shelf for documents, one request per shelf for everything asked in the same task. */
export function createDocumentLookup({
  createClient,
  keyOf,
}: {
  createClient: (run?: ByNameFetch) => DocumentByNameClient | DocumentByIdClient
  keyOf: (row: ResolvedDocumentRow) => string
}) {
  const cache = new Map<string, Promise<FoundDocuments>>()
  const pending = new Map<string, PendingBatch>()
  let client = createClient()

  const reset = (): void => cache.clear()
  onDocumentsChanged(reset)

  const flush = async (projectId: string | null): Promise<void> => {
    const scope = projectScope(projectId)
    const batch = pending.get(scope)
    pending.delete(scope)
    if (!batch) return
    const terms = [...batch.terms.values()]
    const [project, officeShelf] = await Promise.all([
      projectId ? settled(client.project(projectId, terms), new Set()) : Promise.resolve({ rows: [], failed: false }),
      settled(client.officeShelf(terms), SOFT_OFFICE_SHELF_STATUSES),
    ])
    const projectByKey = groupBy(project.rows, keyOf)
    const officeShelfByKey = groupBy(officeShelf.rows, keyOf)
    const error = project.failed || officeShelf.failed
    for (const [key, resolvers] of batch.settle) {
      const found = { project: projectByKey.get(key) ?? [], officeShelf: officeShelfByKey.get(key) ?? [], error }
      for (const resolve of resolvers) resolve(found)
    }
  }

  const request = (projectId: string | null, key: string, term: string): Promise<FoundDocuments> => {
    const scope = projectScope(projectId)
    const batch: PendingBatch = pending.get(scope) ?? { terms: new Map(), settle: new Map() }
    if (!pending.has(scope)) {
      pending.set(scope, batch)
      queueMicrotask(() => void flush(projectId))
    }
    batch.terms.set(key, term)
    return new Promise((resolve) => {
      batch.settle.set(key, [...(batch.settle.get(key) ?? []), resolve])
    })
  }

  return {
    find(projectId: string | null, key: string, term: string): Promise<FoundDocuments> {
      const cacheKey = `${projectScope(projectId)}|${key}`
      const cached = cache.get(cacheKey)
      if (cached) return cached
      const asked = request(projectId, key, term)
      cache.set(cacheKey, asked)
      void asked.then((found) => {
        if (found.error && cache.get(cacheKey) === asked) cache.delete(cacheKey)
      })
      return asked
    },
    reset,
    setFetch(run?: ByNameFetch): void {
      client = createClient(run)
    },
  }
}
