export const CARD_SHELL = 'border-transparent bg-muted/40 shadow-none'

/** Stacked for a thumb; beside each other for a mouse in a narrow window, where they fill the line. */
export const DECISION_ROW =
  'flex flex-wrap gap-2 max-sm:pointer-coarse:flex-col max-sm:pointer-coarse:flex-nowrap sm:items-center sm:justify-end [&>p]:max-sm:basis-full'

export const DECISION_BUTTON = 'max-sm:grow max-sm:pointer-coarse:h-11 max-sm:pointer-coarse:w-full'

/** A decision that stays in sight above the message field while the card it decides runs on below the screen, on the card's own colour. */
export const PINNED_DECISION =
  'sticky bottom-[calc(var(--composer-h,11rem)+3rem)] z-[1] -mx-[16px] bg-card sm:-mx-[20px]'

export const PINNED_DECISION_FILL = 'border-border/60 bg-muted/40 border-t px-[16px] py-2 sm:px-[20px]'
