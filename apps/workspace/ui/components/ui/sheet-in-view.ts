const isOpenSheet = ({ dataset }: HTMLElement): boolean => dataset.presentation === 'sheet' && 'open' in dataset

/** A sheet that is still sliding up while the keyboard goes loses its place in the taller view and would end below its edge. */
export function keepSheetInView(sheet: HTMLElement | null): (() => void) | undefined {
  const view = sheet?.parentElement
  if (!sheet || !view) return undefined
  let height = view.clientHeight
  let frame = 0
  const watcher = new ResizeObserver(() => {
    const before = height
    height = view.clientHeight
    if (height <= before) return
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      if (isOpenSheet(sheet)) view.scrollTop = view.scrollHeight
    })
  })
  watcher.observe(view)
  return () => {
    cancelAnimationFrame(frame)
    watcher.disconnect()
  }
}
