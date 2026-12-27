import type { EntityKey, PlanOpeningInfo } from '@ifc-lite/drawing-2d'

export type PlanOpenings = ReadonlyMap<EntityKey, PlanOpeningInfo>

const CHUNK_BYTES = 16 * 1024 * 1024
const STATEMENT =
  /#(\d+)\s*=\s*(IFCDOOR|IFCDOORSTANDARDCASE|IFCDOORTYPE|IFCDOORSTYLE|IFCWINDOW|IFCWINDOWSTANDARDCASE|IFCWINDOWTYPE|IFCRELDEFINESBYTYPE)\s*\(((?:'[^']*'|[^;'])*)\)\s*;/g
const STATED_AT: Record<string, { index: number; window: boolean }> = {
  IFCDOOR: { index: 11, window: false },
  IFCDOORSTANDARDCASE: { index: 11, window: false },
  IFCDOORTYPE: { index: 10, window: false },
  IFCDOORSTYLE: { index: 8, window: false },
  IFCWINDOW: { index: 11, window: true },
  IFCWINDOWSTANDARDCASE: { index: 11, window: true },
  IFCWINDOWTYPE: { index: 10, window: true },
}

/** Top-level arguments of a STEP entity, quoted strings and nested lists kept whole. */
export function stepArguments(body: string): string[] {
  const parts: string[] = []
  let depth = 0
  let quoted = false
  let start = 0
  for (let i = 0; i < body.length; i++) {
    const char = body[i]
    if (char === "'") quoted = !quoted
    else if (quoted) continue
    else if (char === '(') depth++
    else if (char === ')') depth--
    else if (char === ',' && depth === 0) {
      parts.push(body.slice(start, i).trim())
      start = i + 1
    }
  }
  parts.push(body.slice(start).trim())
  return parts
}

function statedEnum(argument: string | undefined): string | undefined {
  const token = /^\.([A-Z_]+)\.$/.exec(argument ?? '')?.[1]
  return token && token !== 'NOTDEFINED' ? token : undefined
}

/** Each door's operation and window's partitioning as the file states them, the type's when the occurrence states none; keyed for drawing-2d. */
export function planOpeningsOf(bytes: Uint8Array, modelIndex = 0): PlanOpenings {
  const occurrences = new Map<number, { stated?: string; window: boolean }>()
  const types = new Map<number, string>()
  const typeOf = new Map<number, number>()
  const decoder = new TextDecoder('latin1')
  let carry = ''
  for (let offset = 0; offset < bytes.length; offset += CHUNK_BYTES) {
    const text = carry + decoder.decode(bytes.subarray(offset, offset + CHUNK_BYTES), { stream: true })
    const end = offset + CHUNK_BYTES >= bytes.length ? text.length : text.lastIndexOf(';') + 1
    carry = text.slice(end)
    for (const [, id, entity, body] of text.slice(0, end).matchAll(STATEMENT)) {
      const args = stepArguments(body!)
      if (entity === 'IFCRELDEFINESBYTYPE') {
        const type = Number(args[5]?.slice(1))
        for (const object of args[4]?.match(/\d+/g) ?? []) typeOf.set(Number(object), type)
        continue
      }
      const { index, window } = STATED_AT[entity!]!
      const stated = statedEnum(args[index])
      if (entity!.endsWith('TYPE') || entity === 'IFCDOORSTYLE') {
        if (stated) types.set(Number(id), stated)
      } else occurrences.set(Number(id), { stated, window })
    }
  }
  const openings = new Map<EntityKey, PlanOpeningInfo>()
  for (const [id, { stated, window }] of occurrences) {
    const value = stated ?? types.get(typeOf.get(id) ?? -1)
    if (value) openings.set(`${modelIndex}:${id}`, window ? { partitioningType: value } : { operationType: value })
  }
  return openings
}
