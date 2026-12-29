type Opener = (href: string) => boolean

let opener: Opener | null = null

/** Who shows files of the office's server over any page. Answers how to stop. */
export function showServerFiles(open: Opener): () => void {
  opener = open
  return () => {
    if (opener === open) opener = null
  }
}

/** Shows the file of the office's server a link names over the page it stands on. False where the link names none, or nobody here shows them. */
export const openServerFile = (href: string): boolean => opener?.(href) ?? false
