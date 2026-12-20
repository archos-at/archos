// Every radius is written in round pixels; this draws it as the brand's corner shape at the brand's scale (tokens.json corner-shape, radius-scale).
const RADIUS = /^border(-(?:top|bottom|start|end)-(?:left|right|start|end))?-radius$/
const SCALE_VAR = '--ds-radius-scale'
const SCALED = (term) => `calc(${term} * var(${SCALE_VAR}, 1))`
const BRAND_SHAPE = 'var(--ds-corner-shape, round)'
const PILL_PX = 999
const KEYWORD = /^(inherit|initial|unset|revert|revert-layer)$/i
const ZERO = /^0(px|rem|em)?$/

function mapTerms(value, map) {
  let out = ''
  let term = ''
  let depth = 0
  for (const ch of value) {
    if (ch === '(') depth += 1
    if (ch === ')') depth -= 1
    if (depth === 0 && (/\s/.test(ch) || ch === '/')) {
      out += (term ? map(term) : '') + ch
      term = ''
    } else term += ch
  }
  return out + (term ? map(term) : '')
}

const isFull = (value) =>
  /%|infinity/i.test(value) ||
  [...value.matchAll(/(\d*\.?\d+(?:e[+-]?\d+)?)(px|rem|em)\b/gi)].some(([, n, unit]) => Number(n) * (unit.toLowerCase() === 'px' ? 1 : 16) >= PILL_PX)

const insideKeyframes = (node) => {
  for (let p = node.parent; p; p = p.parent) if (p.type === 'atrule' && /keyframes$/i.test(p.name)) return true
  return false
}

function shapeFor(value) {
  const trimmed = value.trim()
  if (KEYWORD.test(trimmed)) return { value, shape: trimmed.toLowerCase() === 'inherit' ? 'inherit' : undefined }
  const terms = []
  mapTerms(trimmed, (t) => terms.push(t))
  if (trimmed.includes(SCALE_VAR) || terms.every((t) => ZERO.test(t))) return { value, shape: undefined }
  if (isFull(trimmed)) return { value, shape: 'round' }
  return { value: mapTerms(trimmed, (t) => (ZERO.test(t) ? t : SCALED(t))), shape: BRAND_SHAPE }
}

module.exports = () => ({
  postcssPlugin: 'squircle-corners',
  OnceExit(root) {
    root.walkDecls(RADIUS, (decl) => {
      const { value, shape } = shapeFor(decl.value)
      decl.value = value
      const corner = decl.prop.replace(RADIUS, (_, side) => `corner${side ?? ''}-shape`)
      if (!shape || insideKeyframes(decl) || decl.parent.some((n) => n.type === 'decl' && n.prop === corner)) return
      decl.cloneAfter({ prop: corner, value: shape })
    })
  },
})
module.exports.postcss = true
