/** Reads `display: none`; binds every method to the real declaration, whose fields happy-dom keeps private. */
export function displayNone(style: CSSStyleDeclaration): CSSStyleDeclaration {
  return new Proxy(style, {
    get: (target, key) => {
      if (key === 'display') return 'none'
      if (key === 'getPropertyValue') {
        return (name: string) => (name === 'display' ? 'none' : target.getPropertyValue(name))
      }
      const value: unknown = Reflect.get(target, key, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
}
