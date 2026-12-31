/** `3`, `3-5` or `3,7,11` as a question about one page. */
export function wantedPages(written: string | undefined): (page: number) => boolean {
  if (written === undefined) return () => true
  const ranges = written.split(',').map((part) => {
    const [first = 0, last = first] = part.split('-').map((number) => Number(number.trim()))
    return [Math.min(first, last), Math.max(first, last)] as const
  })
  return (page) => ranges.some(([first, last]) => page >= first && page <= last)
}
