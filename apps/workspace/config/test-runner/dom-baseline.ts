const FIRST_SEEN = Symbol.for('test-runner.dom-baseline')

type Descriptors = Map<PropertyKey, PropertyDescriptor>

const same = (a: PropertyDescriptor | undefined, b: PropertyDescriptor): boolean =>
  !!a && a.value === b.value && a.get === b.get && a.set === b.set

export function restoreAsFirstSeen(prototype: object): void {
  const firstSeen = Object.getOwnPropertyDescriptor(prototype, FIRST_SEEN)?.value as Descriptors | undefined
  if (!firstSeen) {
    const descriptors: Descriptors = new Map(
      Reflect.ownKeys(prototype).map((key) => [key, Object.getOwnPropertyDescriptor(prototype, key)!]),
    )
    Object.defineProperty(prototype, FIRST_SEEN, { value: descriptors })
    return
  }
  for (const key of Reflect.ownKeys(prototype)) {
    if (key !== FIRST_SEEN && !firstSeen.has(key)) Reflect.deleteProperty(prototype, key)
  }
  for (const [key, descriptor] of firstSeen) {
    if (!same(Object.getOwnPropertyDescriptor(prototype, key), descriptor)) Object.defineProperty(prototype, key, descriptor)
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
