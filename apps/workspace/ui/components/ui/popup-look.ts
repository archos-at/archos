const MOTION =
  'origin-(--transform-origin) transition-[opacity,scale] duration-quick ease-entrance data-starting-style:scale-95 data-starting-style:opacity-0 data-ending-style:scale-95 data-ending-style:opacity-0 data-ending-style:ease-exit motion-reduce:transition-none'

const SHEET =
  'data-[presentation=sheet]:max-h-[80dvh] data-[presentation=sheet]:w-full data-[presentation=sheet]:max-w-none data-[presentation=sheet]:scale-100 data-[presentation=sheet]:rounded-t-[1.25rem] data-[presentation=sheet]:rounded-b-none data-[presentation=sheet]:pt-3 data-[presentation=sheet]:pb-[max(0.75rem,env(safe-area-inset-bottom))] data-[presentation=sheet]:opacity-100 data-[presentation=sheet]:transition-[translate] data-[presentation=sheet]:duration-deliberate'

export const POPUP_LOOK = `bg-popover text-popover-foreground z-50 max-h-(--available-height) overflow-x-hidden overflow-y-auto overscroll-contain rounded-surface p-1 shadow-md outline-none! [--sheet-backdrop:var(--overlay)] ${MOTION} ${SHEET}`

export const POPUP_ITEM =
  "relative flex cursor-default items-center gap-2 rounded-control px-2.5 py-1.5 text-sm select-none [[data-modality=pointer]_&]:outline-none! data-highlighted:bg-hover data-highlighted:text-accent-foreground data-disabled:pointer-events-none data-disabled:opacity-50 pointer-coarse:min-h-11 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 [&_svg:not([class*='text-'])]:text-muted-foreground"

export const POPUP_LABEL = 'text-muted-foreground px-2.5 pt-2 pb-1 text-xs'
