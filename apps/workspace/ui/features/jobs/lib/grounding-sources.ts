export interface DocumentDetail {
  folder: string | null
  version: string | null
}

export interface PickableNorm {
  id: string
  short: string
  title: string
}

const PICK_LIMIT = 50

export async function searchNorms(q: string, signal?: AbortSignal): Promise<PickableNorm[]> {
  const query = new URLSearchParams({ limit: String(PICK_LIMIT) })
  if (q.trim()) query.set('topic', q.trim())
  const response = await fetch(`/api/norms?${query.toString()}`, { signal })
  if (!response.ok) throw new Error(`Failed to list norms: ${response.status}`)
  const body = (await response.json()) as { norms?: PickableNorm[] }
  return (body.norms ?? []).map((norm) => ({ id: norm.id, short: norm.short, title: norm.title }))
}
