import { useEffect, useState } from 'react'
import type { AppToolName } from '@/lib/agent-api/catalog/app-views'
import { callTool, pictureOf, type ToolCaller } from './call-tool'

export type PageTool = Extract<AppToolName, `${string}-page`>

export interface PagePlace {
  id: string
  page: number
}

export type PagePicture = { state: 'loading' } | { state: 'missing' } | { state: 'drawn'; src: string }

const LOADING: PagePicture = { state: 'loading' }
const MISSING: PagePicture = { state: 'missing' }
const held = new WeakMap<ToolCaller, { pictures: Map<string, Promise<PagePicture>>; last: Promise<unknown> }>()

/** One page at a time: a view may ask for twenty, and the host runs each as a tool call. */
function pictureFor(app: ToolCaller, tool: PageTool, place: PagePlace, longSide: number): Promise<PagePicture> {
  const store = held.get(app) ?? { pictures: new Map<string, Promise<PagePicture>>(), last: Promise.resolve() }
  held.set(app, store)
  const key = [place.id, place.page, longSide].join('|')
  const known = store.pictures.get(key)
  if (known) return known
  const picture = store.last.then(async (): Promise<PagePicture> => {
    const src = await callTool(app, tool, { ...place, longSide }).then(pictureOf, () => null)
    return src ? { state: 'drawn', src } : MISSING
  })
  store.pictures.set(key, picture)
  store.last = picture
  return picture
}

export function usePagePicture(app: ToolCaller, tool: PageTool, place: PagePlace | null, longSide: number): PagePicture {
  const key = place ? [place.id, place.page].join('|') : null
  const [read, setRead] = useState<{ key: string; picture: PagePicture } | null>(null)
  useEffect(() => {
    if (!key) return
    const cut = key.lastIndexOf('|')
    let current = true
    void pictureFor(app, tool, { id: key.slice(0, cut), page: Number(key.slice(cut + 1)) }, longSide).then((picture) => current && setRead({ key, picture }))
    return () => {
      current = false
    }
  }, [app, tool, key, longSide])
  if (!key) return MISSING
  return read?.key === key ? read.picture : LOADING
}
