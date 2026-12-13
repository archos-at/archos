import { createHash } from 'node:crypto'

const names = new Map<string, string>()

export function fileIdOf(name: string): string {
  const hex = createHash('sha256').update(name).digest('hex')
  const id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`
  names.set(id, name)
  return id
}

export const fileNameOf = (id: string): string => names.get(id) ?? id
