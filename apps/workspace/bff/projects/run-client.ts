import type { ZodType } from 'zod'

class RunRequestError extends Error {
  constructor(readonly status: number) {
    super(`Request failed with ${status}`)
    this.name = 'RunRequestError'
  }
}

export async function requestAs<T>(schema: ZodType<T, unknown>, path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, init)
  if (!response.ok) throw new RunRequestError(response.status)
  return schema.parse(await response.json())
}

export const postJson = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
})
