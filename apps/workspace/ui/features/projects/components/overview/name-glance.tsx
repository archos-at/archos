import type { JSX } from 'react'

const NAMED = 2

/** Who is on a list in one line. Where the names run out of room, how many more there are still stands. */
export function NameGlance({ names }: { names: readonly string[] }): JSX.Element {
  const rest = names.length - NAMED
  return (
    <span className="flex min-w-0 gap-1">
      <span className="truncate">{names.slice(0, NAMED).join(', ')}</span>
      {rest > 0 && <span className="shrink-0">+{rest}</span>}
    </span>
  )
}
