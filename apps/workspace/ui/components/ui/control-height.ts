export const CONTROL_HEIGHT = {
  default: 'h-9 pointer-coarse:h-11',
  sm: 'h-8 pointer-coarse:h-11',
  field: 'h-10 pointer-coarse:h-11',
} as const

/** For a button whose words may take a second line before they are cut. */
export const WRAPPING_LABEL = {
  sm: 'h-auto min-h-8 max-w-full flex-wrap gap-y-1 py-1.5 whitespace-normal pointer-coarse:h-auto pointer-coarse:min-h-11',
  default: 'h-auto min-h-9 max-w-full px-[16px] whitespace-normal pointer-coarse:h-auto pointer-coarse:min-h-11',
  lg: 'h-auto min-h-11 max-w-full whitespace-normal px-[16px] py-2 pointer-coarse:h-auto',
} as const

export type ControlSize = keyof typeof CONTROL_HEIGHT
