const NULL_SCHEMA = { type: 'null' }

function isNullSchema(value: unknown): boolean {
  return typeof value === 'object' && value !== null && JSON.stringify(value) === JSON.stringify(NULL_SCHEMA)
}

export function compacted<T>(schema: T): T {
  if (Array.isArray(schema)) return schema.map((item) => compacted(item)) as T
  if (typeof schema !== 'object' || schema === null) return schema
  const node = Object.fromEntries(
    Object.entries(schema)
      .filter(([key, value]) => !(key === 'title' && typeof value === 'string') && !(key === 'default' && (value === null || value === '')))
      .map(([key, value]) => [key, compacted(value)]),
  ) as Record<string, unknown>
  const nullable = 'default' in schema && (schema as { default: unknown }).default === null ? node.anyOf : undefined
  if (!Array.isArray(nullable) || nullable.length !== 2 || !nullable.some(isNullSchema)) return node as T
  const { anyOf: _anyOf, ...rest } = node
  return { ...(nullable.find((branch) => !isNullSchema(branch)) as object), ...rest } as T
}
