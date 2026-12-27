import { fitForPageTitle } from '@/lib/pages/page-limits'
import type { PageView } from '@/lib/pages/page-wire'
import { linesOf, newPageSheetLeft, useNewPageOpening, type TypedAhead } from '../pages/lib/new-page-opening'
import { pageOpened } from '../pages/lib/open-pages'
import { pageClient } from '../pages/lib/page-client'
import { useFilePreviewStore } from '../stores/file-preview-store'

export async function saveTypedAhead(page: PageView, { title, text }: TypedAhead): Promise<PageView> {
  const wanted = fitForPageTitle(title).trim()
  const paragraphs = (text ?? '').split('\n').flatMap((line) => line.trim() || [])
  const markdown = paragraphs.length > 0 ? `${paragraphs.join('\n\n')}\n` : null
  const named = wanted ? await pageClient.rename(page.id, wanted) : page.title
  if (markdown !== null) await pageClient.save(page.id, markdown, page.contentHash)
  return { ...page, title: named }
}

/** Until the page's own fields stand there, what is typed on the empty sheet is what the page holds. */
export function sheetWritesInto(page: PageView): void {
  let saving: Promise<void> | null = null
  const typed = (): TypedAhead => linesOf(useNewPageOpening.getState().typed)
  const flush = (): Promise<void> => (saving ??= saveTypedAhead(page, typed()).then(() => undefined))
  const closed = pageOpened(page.id, {
    flush,
    typed: () => {
      const { title, text } = typed()
      return { title: title.trim(), text: text ?? '' }
    },
  })
  const stopPreview = useFilePreviewStore.subscribe(({ file }, { file: before }) => {
    if (before?.id !== page.id || file?.id === page.id) return
    void flush().catch(() => undefined)
    newPageSheetLeft()
  })
  const stop = useNewPageOpening.subscribe(({ shownOn }) => {
    if (shownOn !== null) return
    stop()
    stopPreview()
    closed()
  })
}

export function leaveNewPageSheet(): void {
  const { pageId } = useNewPageOpening.getState()
  const preview = useFilePreviewStore.getState()
  if (pageId !== null && preview.file?.id === pageId) preview.close()
  newPageSheetLeft()
}
