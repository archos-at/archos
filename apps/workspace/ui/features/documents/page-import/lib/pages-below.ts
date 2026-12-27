import type { ExportedPage } from './page-export'

export function pagesBelow(pages: readonly ExportedPage[]): { page: ExportedPage; count: number }[] {
  const parents = new Map(pages.map(({ key, parent }) => [key, parent]))
  const counts = new Map<string, number>()
  for (const { parent } of pages) {
    let top = parent
    for (let above = top; above; above = parents.get(above) ?? null) top = above
    if (top) counts.set(top, (counts.get(top) ?? 0) + 1)
  }
  return pages.filter(({ parent }) => parent === null).map((page) => ({ page, count: counts.get(page.key) ?? 0 }))
}
