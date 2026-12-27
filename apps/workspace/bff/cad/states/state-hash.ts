import { createHash } from 'node:crypto'
import type { CadStateList } from './piece'

export const hashOf = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex')

/** Two states with this hash hold the same model. The connector computes the same one, so it can tell whether the newest state is what is open. */
export function stateHash(frame: string, elements: CadStateList): string {
  const listed = Object.entries(elements).map(([guid, hash]) => `${guid}:${hash}`)
  return hashOf([hashOf(frame), ...listed.sort()].join('\n'))
}
