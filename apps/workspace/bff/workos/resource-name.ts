export const WORKOS_RESOURCE_NAME_LIMIT = 48

export function workosResourceName(name: string): string {
  if (name.length <= WORKOS_RESOURCE_NAME_LIMIT) return name
  const kept = name.slice(0, WORKOS_RESOURCE_NAME_LIMIT - 1).replace(/[\uD800-\uDBFF]$/, '')
  return `${kept}…`
}
