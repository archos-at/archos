import { getSchema } from '@tiptap/core'
import type { Node as PageNode, Schema } from '@tiptap/pm/model'
import type { EditorState, Transaction } from '@tiptap/pm/state'
import { FROM_OTHERS } from './edit-origin'
import { mergedPage } from './merge/blocks'
import { changesTo } from './merge/steps'
import { startOf, type UnsentText } from './page-saver'
import { PAGE_SCHEMA } from './page-schema'
import { PageText, pageContent, readPageSource, type PageSource } from './page-source'

export interface ReadPage {
  readonly page: PageNode
  readonly source: PageSource
}

export function readPage(markdown: string, schema: Schema): ReadPage {
  const source = readPageSource(markdown)
  return { page: schema.nodeFromJSON(pageContent(source)), source }
}

/** What others wrote since the base, taken into the page a person has open, their caret and their undoing left alone. */
export function theirsTakenIn(state: EditorState, base: PageNode, theirs: PageNode): Transaction | null {
  return changesTo(state, mergedPage(base, state.doc, theirs))?.setMeta('addToHistory', false).setMeta(FROM_OTHERS, true).setMeta('preventAutolink', true) ?? null
}

let schema: Schema | null = null

/** The same for a page nobody has open. */
export function mergedMarkdown(base: string, mine: string, theirs: string): string {
  if (theirs === base || mine === theirs) return mine
  if (mine === base) return theirs
  schema ??= getSchema(PAGE_SCHEMA)
  const [before, own, others] = [base, mine, theirs].map((markdown) => readPage(markdown, schema as Schema)) as [ReadPage, ReadPage, ReadPage]
  const text = new PageText()
  for (const { page, source } of [own, others]) text.remember(page, source)
  return text.write(mergedPage(before.page, own.page, others.page))
}

/** What was written here and not sent yet, on top of what the page says by now. */
export const withUnsent = ({ base, markdown, sent }: UnsentText, now: string): string => mergedMarkdown(startOf(now, base.markdown, sent === null ? [] : [sent]), markdown, now)
