import type { JSX } from 'react'

/** One word to press in the dark pill over the model. */
export function PillWord({
  label,
  'data-attr': attr,
  onClick,
}: {
  label: string
  'data-attr': string
  onClick: () => void
}): JSX.Element {
  return (
    <button
      type="button"
      data-attr={attr}
      className="hover:opacity-80 focus-visible:bg-background/15 border-background/25 shrink-0 border-l px-2.5 py-1.5 pointer-coarse:min-h-11"
      onClick={onClick}
    >
      {label}
    </button>
  )
}
