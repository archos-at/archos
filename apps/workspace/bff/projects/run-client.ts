import type { ZodType } from 'zod'
import { request } from '@/lib/api/json-client'

export function requestAs<T>(schema: ZodType<T, unknown>, path: string, init: RequestInit = {}): Promise<T> {
  return request((url, options) => fetch(url, options), path, init, (value) => schema.parse(value))
}
