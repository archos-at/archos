import type { AgentOperation } from '../operation'

export function routeNamed<const L extends readonly AgentOperation[], const N extends L[number]['name']>(
  list: L,
  name: N,
): Extract<L[number], { readonly name: N }> {
  const found = list.find((op) => op.name === name)
  if (!found) throw new Error(`no route operation named ${name}`)
  return found as Extract<L[number], { readonly name: N }>
}
