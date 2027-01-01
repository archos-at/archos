export const CARD_SHELL = 'border-transparent bg-muted/40 shadow-none'

// A decision in flight sets `aria-disabled`, not `disabled`, so focus stays on the pressed button;
// `StackedLabel` keeps that button as wide as its longer label.
export const DECISION_ROW =
  'flex flex-wrap gap-2 max-sm:pointer-coarse:flex-col max-sm:pointer-coarse:flex-nowrap sm:items-center sm:justify-end [&>p]:max-sm:basis-full'

export const DECISION_BUTTON = 'max-sm:grow max-sm:pointer-coarse:h-11 max-sm:pointer-coarse:w-full'

/** A decision that stays in sight above the message field while the card it decides runs on below the screen, on the card's own colour. */
export const PINNED_DECISION =
  'sticky bottom-[calc(var(--composer-h,11rem)+3rem)] max-sm:bottom-[calc(var(--composer-h,11rem)+0.75rem)] short:static z-[1] -mx-[16px] bg-card sm:-mx-[20px]'

/** Keeps what scrolls behind the buttons out of sight down to the message field, and lets it fade out above them. */
export const PINNED_DECISION_GROUND =
  'pointer-events-none absolute inset-x-0 -top-4 -bottom-16 -z-10 bg-card [mask-image:linear-gradient(transparent,#000_1rem)] max-sm:-bottom-6 short:hidden'

export const PINNED_DECISION_GROUND_TINT = 'bg-muted/40 size-full max-sm:in-data-answer-body:hidden'

export const PINNED_DECISION_FILL = 'border-border/60 bg-muted/40 border-t px-[16px] py-2 sm:px-[20px]'

export const PINNED_DECISION_ROW = 'flex items-center gap-2 max-sm:gap-1'
