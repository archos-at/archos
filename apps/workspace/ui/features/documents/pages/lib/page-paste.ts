import type { Schema } from '@tiptap/pm/model'
import { Slice, type ResolvedPos } from '@tiptap/pm/model'
import { pageContent, readPageSource } from './page-source'

const SAME_ORIGIN_IMAGE = /^\/(?![/\\])/

export function pastedText(text: string, $context: ResolvedPos, plain: boolean, schema: Schema): Slice | null {
  if (plain || $context.parent.type.spec.code || text.trim() === '') return null
  const page = schema.nodeFromJSON(pageContent(readPageSource(text.replace(/\r\n?/g, '\n').trim())))
  const open = page.childCount === 1 && page.firstChild?.type.name === 'paragraph' ? 1 : 0
  return new Slice(page.content, open, open)
}

export function pastedHtml(html: string): string {
  const pasted = new DOMParser().parseFromString(html, 'text/html')
  for (const image of pasted.querySelectorAll('img')) if (!SAME_ORIGIN_IMAGE.test(image.getAttribute('src') ?? '')) image.remove()
  return pasted.body.innerHTML
}
