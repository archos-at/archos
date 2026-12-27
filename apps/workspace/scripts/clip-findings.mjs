/** Runs in the page (`page.evaluate`), so it reaches nothing outside itself. */
export function clipFindings() {
  const out = []
  const vw = window.innerWidth
  const label = (el) => {
    const id = el.getAttribute('data-testid') || el.id || ''
    const txt = (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 60)
    return `${el.tagName.toLowerCase()}${id ? `[${id}]` : ''} "${txt}"`
  }
  const visible = (el) => {
    const r = el.getBoundingClientRect()
    if (r.width < 2 || r.height < 2) return false
    const cs = getComputedStyle(el)
    if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) return false
    if (el.closest('[aria-hidden="true"], .sr-only, nextjs-portal')) return false
    if (cs.clip && cs.clip !== 'auto') return false
    return true
  }
  const shownText = (el) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    let text = ''
    for (let node = walker.nextNode(); node; node = walker.nextNode()) if (!node.parentElement?.closest('.sr-only') && node.parentElement?.checkVisibility() !== false) text += node.textContent
    return text
  }
  const words = (value) => value.replace(/[^\p{L}\p{N}]+/gu, '')
  const reachable = (el) => {
    const text = words(shownText(el))
    for (let node = el; node && node !== document.body; node = node.parentElement) {
      const t = (node.getAttribute('title') || '') + ' ' + (node.getAttribute('aria-label') || '')
      if (text && words(t).includes(text)) return true
    }
    return !text
  }
  const outsetShadowReach = (value) => {
    if (!value || value === 'none') return null
    const reach = { top: 0, right: 0, bottom: 0, left: 0 }
    for (const layer of value.split(/,(?![^(]*\))/)) {
      if (/\binset\b/.test(layer)) continue
      const [x = 0, y = 0, blur = 0, spread = 0] = (layer.replace(/rgba?\([^)]*\)/g, '').match(/-?[\d.]+px/g) ?? []).map(parseFloat)
      reach.top = Math.max(reach.top, blur + spread - y)
      reach.bottom = Math.max(reach.bottom, blur + spread + y)
      reach.left = Math.max(reach.left, blur + spread - x)
      reach.right = Math.max(reach.right, blur + spread + x)
    }
    return reach.top + reach.right + reach.bottom + reach.left > 0 ? reach : null
  }
  const hasOwnFill = (acs) => (acs.backgroundColor !== 'rgba(0, 0, 0, 0)' && acs.backgroundColor !== 'transparent') || acs.backgroundImage !== 'none'
  const scrollsSidewaysWithMore = (acs, a) => (acs.overflowX === 'auto' || acs.overflowX === 'scroll') && a.scrollWidth > a.clientWidth + 1
  const all = Array.from(document.querySelectorAll('body *'))
  for (const el of all) {
    if (!visible(el)) continue
    const cs = getComputedStyle(el)
    const hiddenX = cs.overflowX === 'hidden' || cs.overflowX === 'clip' || cs.textOverflow === 'ellipsis'
    const hiddenY = cs.overflowY === 'hidden' || cs.overflowY === 'clip'
    if (el.childElementCount === 0 || cs.textOverflow === 'ellipsis' || cs.webkitLineClamp !== 'none') {
      const cutX = hiddenX && el.scrollWidth > el.clientWidth + 1
      const cutY = hiddenY && el.scrollHeight > el.clientHeight + 1 && (cs.webkitLineClamp !== 'none' || el.childElementCount === 0)
      if ((cutX || cutY) && !reachable(el)) out.push({ kind: 'cut-text', el: label(el), w: [el.scrollWidth, el.clientWidth] })
    }
    if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && el.scrollWidth > el.clientWidth + 1 && el !== document.scrollingElement) {
      out.push({ kind: 'h-scroll', el: label(el), w: [el.scrollWidth, el.clientWidth] })
    }
    if (/^(BUTTON|A|INPUT)$/.test(el.tagName)) {
      const r = el.getBoundingClientRect()
      if (r.right > vw + 1 || r.left < -1) out.push({ kind: 'off-screen', el: label(el), x: [Math.round(r.left), Math.round(r.right)] })
    }
    const reach = outsetShadowReach(cs.boxShadow)
    if (reach) {
      const ring = /0px 0px 0px 1px/.test(cs.boxShadow)
      const r = el.getBoundingClientRect()
      let scrolled = false
      let shadowEnded = false
      for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
        const acs = getComputedStyle(a)
        const clipsX = acs.overflowX !== 'visible'
        const clipsY = acs.overflowY !== 'visible'
        if (!clipsX && !clipsY) continue
        if (scrolled && !clipsX) continue
        const ar = a.getBoundingClientRect()
        const scrollsY = (acs.overflowY === 'auto' || acs.overflowY === 'scroll') && a.scrollHeight > a.clientHeight + 1
        const inView = r.bottom > ar.top && r.top < ar.bottom && r.right > ar.left && r.left < ar.right
        if (!inView) break
        const ringCut = ring && ((clipsX && (r.left - 1 < ar.left || r.right + 1 > ar.right)) ||
          (clipsY && !scrollsY && !scrolled && (r.top - 1 < ar.top || r.bottom + 1 > ar.bottom)))
        const edge = (side) => ({ left: ar.left, right: window.innerWidth - ar.right, top: ar.top, bottom: window.innerHeight - ar.bottom })[side]
        const shadowCut = !shadowEnded && !hasOwnFill(acs) && (
          (clipsY && !scrollsY && !scrolled && (r.bottom + reach.bottom - ar.bottom > 2 && edge('bottom') > 2 || ar.top - (r.top - reach.top) > 2 && edge('top') > 2)) ||
          (clipsX && !scrollsSidewaysWithMore(acs, a) && (r.right + reach.right - ar.right > 2 && edge('right') > 2 || ar.left - (r.left - reach.left) > 2 && edge('left') > 2)))
        if (scrollsY) scrolled = true
        if (ringCut || shadowCut) {
          out.push({ kind: ringCut ? 'clipped-edge' : 'clipped-shadow', el: label(el), by: label(a).slice(0, 60) })
          break
        }
        if (hasOwnFill(acs)) shadowEnded = true
      }
    }
  }
  for (const el of all) {
    if (!visible(el)) continue
    const cs = getComputedStyle(el)
    if (!cs.boxShadow || !/0px 0px 0px 1px/.test(cs.boxShadow)) continue
    const r = el.getBoundingClientRect()
    if (r.top < 0 || r.bottom > window.innerHeight) continue
    let floating = false
    for (let a = el; a && a !== document.body; a = a.parentElement) if (getComputedStyle(a).position === 'fixed') floating = true
    if (floating) continue
    const points = [[(r.left + r.right) / 2, r.bottom + 0.5], [(r.left + r.right) / 2, r.top - 0.5], [r.left - 0.5, (r.top + r.bottom) / 2], [r.right + 0.5, (r.top + r.bottom) / 2]]
    for (const [x, y] of points) {
      if (x < 0 || x >= vw || y < 0 || y >= window.innerHeight) continue
      const top = document.elementFromPoint(x, y)
      if (!top || top === el || el.contains(top) || top.contains(el)) continue
      const bg = getComputedStyle(top).backgroundColor
      if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent' && /sticky|fixed/.test(getComputedStyle(top).position)) {
        out.push({ kind: 'edge-painted-over', el: label(el), by: label(top).slice(0, 60) })
        break
      }
    }
  }
  const scrolls = (cs) => /auto|scroll/.test(`${cs.overflowX} ${cs.overflowY}`)
  for (const el of all) {
    if (getComputedStyle(el).position !== 'absolute' || !el.offsetParent) continue
    const holder = el.offsetParent
    let box = el.parentElement
    while (box && box !== holder && !scrolls(getComputedStyle(box))) box = box.parentElement
    if (!box || box === holder) continue
    let outer = holder
    while (outer && outer !== document.body && !scrolls(getComputedStyle(outer))) outer = outer.parentElement
    if (!outer || outer.scrollHeight <= outer.clientHeight + 1) continue
    if (el.getBoundingClientRect().bottom > box.getBoundingClientRect().bottom + 1) {
      out.push({ kind: 'escaped-absolute', el: label(el), by: label(outer).slice(0, 60) })
    }
  }
  return out
}
