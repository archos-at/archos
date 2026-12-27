import type { AgentOperation } from '../operation'

export function routeNamed<const L extends readonly AgentOperation[], const N extends L[number]['name']>(
  list: L,
  name: N,
): Extract<L[number], { readonly name: N }> {
  const found = list.find((op) => op.name === name)
  if (!found) throw new Error(`no route operation named ${name}`)
  return found as Extract<L[number], { readonly name: N }>
}

type RoutesNamed<L extends readonly AgentOperation[], T> = {
  readonly [K in keyof T]: Extract<L[number], { readonly name: T[K] }>
}

export function routesNamed<
  const L extends readonly AgentOperation[],
  const T extends Readonly<Record<string, L[number]['name']>>,
>(list: L, names: T): RoutesNamed<L, T> {
  const routes: Readonly<Record<string, AgentOperation>> = Object.fromEntries(
    Object.entries(names).map(([variant, name]) => [variant, routeNamed(list, name)]),
  )
  return routes as RoutesNamed<L, T>
}
