
interface ProxyRoute {
  method: 'GET'
  shape: readonly string[]
}

export const PROXY_ROUTES: readonly ProxyRoute[] = [{ method: 'GET', shape: ['data_sources'] }]

function matches(route: ProxyRoute, method: string, path: readonly string[]): boolean {
  if (route.method !== method || route.shape.length !== path.length) return false
  return route.shape.every((segment, index) => segment === path[index])
}

export function isForwardableV1Request(method: string, path: readonly string[]): boolean {
  const upper = method.toUpperCase()
  return PROXY_ROUTES.some((route) => matches(route, upper, path))
}
