export function coverPageBehind(panel: HTMLElement, page: HTMLElement): () => void {
  if (!page.contains(panel)) return () => undefined
  const covered: Element[] = []
  let node: Element = panel
  while (node !== page && node.parentElement) {
    for (const sibling of node.parentElement.children) {
      if (sibling === node || sibling.hasAttribute('inert')) continue
      sibling.setAttribute('inert', '')
      covered.push(sibling)
    }
    node = node.parentElement
  }
  return () => covered.forEach((element) => element.removeAttribute('inert'))
}
