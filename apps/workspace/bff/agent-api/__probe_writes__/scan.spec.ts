/**
 * @vitest-environment node
 */
import { expect, it } from 'vitest'
import { z } from 'zod'
import { AGENT_OPERATIONS } from '../catalog'
import { annotationsOf } from '../operation'
import { KEY_TARGETS } from '../operation-targets'

it('scans', () => {
  const out: string[] = []
  for (const op of AGENT_OPERATIONS) {
    if (!op.body) continue
    let js: any
    try { js = z.toJSONSchema(op.body as any, { unrepresentable: 'any', io: 'input' }) } catch (e) { out.push(`${op.name} ERR`); continue }
    const walk = (n: any, path: string) => {
      if (!n || typeof n !== 'object') return
      for (const k of ['anyOf', 'oneOf', 'allOf']) for (const m of n[k] ?? []) walk(m, path)
      if (n.items) { walk(n.items, `${path}[]`) }
      for (const [k, v] of Object.entries<any>(n.properties ?? {})) {
        const p = `${path}.${k}`
        const arr = v.type === 'array' ? v : (v.anyOf ?? []).find((m: any) => m.type === 'array')
        if (arr && (KEY_TARGETS[k] || /id/i.test(k)) ) out.push(`${op.name} ${annotationsOf(op).readOnlyHint ? 'R' : 'W'}${op.sensitivity ? 'S' : ''} ${p} max=${arr.maxItems} known=${KEY_TARGETS[k] ?? '-'}`)
        if (arr && arr.items?.properties && Object.keys(arr.items.properties).some((x) => KEY_TARGETS[x] || x === 'id')) out.push(`${op.name} ${annotationsOf(op).readOnlyHint ? 'R' : 'W'} ${p}[] {${Object.keys(arr.items.properties)}} max=${arr.maxItems}`)
        walk(v, p)
      }
      if (n.properties?.kind && n.properties?.id) out.push(`${op.name} KINDID ${path} ${JSON.stringify(n.properties.kind).slice(0, 120)}`)
      for (const k of Object.keys(n.properties ?? {})) if (/(document|folder|project|conversation|mail|model)s?(Id|Ids)$/i.test(k) && !KEY_TARGETS[k]) out.push(`${op.name} ${annotationsOf(op).readOnlyHint ? 'R' : 'W'} UNKNOWNKEY ${path}.${k}`)
    }
    walk(js, '')
  }
  console.log([...new Set(out)].join('\n'))
  expect(1).toBe(1)
})
