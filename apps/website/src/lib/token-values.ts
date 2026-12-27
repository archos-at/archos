import tokensCss from '../styles/brand/tokens.css?raw'

const LIGHT = new Map<string, string>()
for (const block of tokensCss.split(/\[data-theme="dark"\]\s*\{[^}]*\}/)) {
  for (const [, name, value] of block.matchAll(/(--[\w-]+):\s*([^;]+);/g)) {
    if (!LIGHT.has(name)) LIGHT.set(name, value.trim())
  }
}

export function withTokens(css: string, own: Record<string, string> = {}): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/var\((--[\w-]+)\)/g, (_match, name: string) => {
    const value = own[name] ?? LIGHT.get(name)
    if (value === undefined) throw new Error(`a drawing reads ${name}, which tokens.css does not define.`)
    return value
  })
}
