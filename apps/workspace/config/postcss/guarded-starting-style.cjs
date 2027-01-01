// Chromium 118, the browser inside Archicad 30, loses the page when it reuses a stylesheet that holds `@starting-style`: it walks the
// rules of the sheet and takes that one for a kind it is not. It does not look inside `@supports`, so every one is put into one.
const GUARD = { name: 'supports', params: '(opacity: 0)' }

const isGuarded = (node) => {
  for (let p = node.parent; p; p = p.parent) if (p.type === 'atrule' && p.name === GUARD.name) return true
  return false
}

module.exports = () => ({
  postcssPlugin: 'guarded-starting-style',
  OnceExit(root, { AtRule }) {
    root.walkAtRules('starting-style', (rule) => {
      if (isGuarded(rule)) return
      const guard = new AtRule({ ...GUARD, source: rule.source })
      rule.replaceWith(guard)
      guard.append(rule)
    })
  },
})
module.exports.postcss = true
