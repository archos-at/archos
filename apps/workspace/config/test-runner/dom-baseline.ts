const FIRST_SEEN = Symbol.for('test-runner.dom-baseline')

type Descriptors = Map<PropertyKey, PropertyDescriptor>

const ATTRIBUTES = ['value', 'get', 'set', 'writable', 'enumerable', 'configurable'] as const

const same = (a: PropertyDescriptor | undefined, b: PropertyDescriptor): boolean =>
  !!a && ATTRIBUTES.every((attribute) => a[attribute] === b[attribute])

const nameOf = (prototype: object, key: PropertyKey): string =>
  `${(prototype as { constructor?: { name?: string } }).constructor?.name ?? 'prototype'}.prototype.${String(key)}`

export function restoreAsFirstSeen(prototype: object): void {
  const firstSeen = Object.getOwnPropertyDescriptor(prototype, FIRST_SEEN)?.value as Descriptors | undefined
  if (!firstSeen) {
    const descriptors: Descriptors = new Map(
      Reflect.ownKeys(prototype).map((key) => [key, Object.getOwnPropertyDescriptor(prototype, key)!]),
    )
    Object.defineProperty(prototype, FIRST_SEEN, { value: descriptors })
    return
  }
  const stuck: string[] = []
  for (const key of Reflect.ownKeys(prototype)) {
    if (key === FIRST_SEEN || firstSeen.has(key)) continue
    if (!Reflect.deleteProperty(prototype, key)) stuck.push(nameOf(prototype, key))
  }
  for (const [key, descriptor] of firstSeen) {
    if (same(Object.getOwnPropertyDescriptor(prototype, key), descriptor)) continue
    if (!Reflect.defineProperty(prototype, key, descriptor)) stuck.push(nameOf(prototype, key))
  }
  if (stuck.length > 0) {
    throw new Error(
      `A spec file this worker ran earlier defined ${stuck.join(', ')} with configurable: false, so it cannot be reset ` +
        'and every later file would run against it. Define a stub on a shared DOM class with configurable: true.',
    )
  }
}

const CLASS_NAME = /^[A-Z]/

export function domNodePrototypes(scope: object = globalThis): object[] {
  const classes = scope as Record<string, { prototype?: unknown } | undefined>
  const node = classes.Node?.prototype
  if (typeof node !== 'object' || node === null) return []
  const found = new Set<object>([node])
  for (const name of Object.getOwnPropertyNames(scope)) {
    if (!CLASS_NAME.test(name)) continue
    const prototype = classes[name]?.prototype
    if (typeof prototype === 'object' && prototype !== null && Object.prototype.isPrototypeOf.call(node, prototype)) found.add(prototype)
  }
  return [...found]
}
