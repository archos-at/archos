export interface AsyncState<T> {
  data: T | null
  isLoading: boolean
  error: string | null
}

/** An answer together with the version of the model it belongs to. */
export interface Versioned<T> extends AsyncState<T> {
  readAt: string | null
}

export const IDLE = { data: null, isLoading: false, error: null } as const

export class RequestError extends Error {
  constructor(readonly status: number) {
    super(`${status}`)
  }
}

export const isRefusal = (error: unknown): boolean => error instanceof RequestError && error.status >= 400 && error.status < 500

export async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init)
  if (!response.ok) throw new RequestError(response.status)
  return (await response.json()) as T
}
