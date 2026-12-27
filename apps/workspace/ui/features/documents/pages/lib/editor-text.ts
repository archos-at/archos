import type { Editor } from '@tiptap/core'
import { mergedMarkdown, readPage, theirsTakenIn } from './page-merge'
import type { WrittenText } from './page-saver'
import type { PageText } from './page-source'

const LOOKED_AT_EVERY_MS = 50
const WAITED_AT_MOST_MS = 2_000

/** A word being put together on a phone or with an accent is not disturbed. */
async function wordIsWhole({ view }: Editor): Promise<void> {
  for (let waited = 0; view.composing && waited < WAITED_AT_MOST_MS; waited += LOOKED_AT_EVERY_MS) await new Promise((done) => setTimeout(done, LOOKED_AT_EVERY_MS))
}

/** The page's text while somebody has it open. Once the editor is gone it is what stood in it last. */
export function textInEditor(editor: Editor, text: PageText): WrittenText {
  let last = ''
  const read = (): string => {
    if (!editor.isDestroyed) last = text.write(editor.state.doc)
    return last
  }
  const mergeIn = (base: string, theirs: string): void => {
    if (editor.isDestroyed) return void (last = mergedMarkdown(base, last, theirs))
    const [before, now] = [readPage(base, editor.schema), readPage(theirs, editor.schema)]
    text.remember(now.page, now.source)
    const changes = theirsTakenIn(editor.state, before.page, now.page)
    if (changes) editor.view.dispatch(changes)
    read()
  }
  return { read, mergeIn: (base, theirs) => (!editor.isDestroyed && editor.view.composing ? wordIsWhole(editor).then(() => mergeIn(base, theirs)) : mergeIn(base, theirs)) }
}
