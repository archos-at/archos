'use client'

import { SearchField } from '@/components/ui/search-field'
import type { ControlSize } from '@/components/ui/control-height'
import { cn } from '@/lib/utils'

interface FileSearchFieldProps {
  value: string
  onChange: (value: string) => void
  onSubmit: () => void
  onClear: () => void
  /** The arrow down leaves the field for the first of what is listed under it. */
  onStepIn?: () => void
  placeholder: string
  searchLabel: string
  resetLabel: string
  className?: string
  size?: ControlSize
}

/** The search's box in a tool row, the same on every place of the Ablage and the Bürobibliothek: it flexes up to 576px from the row's start, the place's own tools at the row's end. */
export const TOOL_ROW_SEARCH_CLASS = 'min-w-40 max-w-xl flex-1'

export function FileSearchField({
  value,
  onChange,
  onSubmit,
  onClear,
  onStepIn,
  placeholder,
  searchLabel,
  resetLabel,
  className,
  size = 'default',
}: FileSearchFieldProps) {
  return (
    <form
      className={cn('flex min-w-0 items-center gap-2', size === 'sm' ? 'min-h-8' : 'min-h-9', className)}
      onSubmit={(e) => {
        e.preventDefault()
        onSubmit()
      }}
    >
      <SearchField
        type="text"
        className="min-w-0 flex-1"
        value={value}
        onChange={onChange}
        onClear={onClear}
        placeholder={placeholder}
        label={searchLabel}
        clearLabel={resetLabel}
        size={size}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && onStepIn && !event.defaultPrevented) {
            event.preventDefault()
            onStepIn()
            return
          }
          if (event.key !== 'Escape' || event.defaultPrevented || value === '') return
          event.preventDefault()
          event.stopPropagation()
          onClear()
        }}
        inputClassName="pr-10 md:pr-9 border-field-border bg-sheet shadow-none hover:border-foreground/60 focus-visible:border-foreground dark:bg-background"
        clearClassName={cn(
          'right-1 pointer-coarse:size-11 md:right-1.5 md:size-6',
          size === 'sm' ? 'size-7' : 'size-9'
        )}
      />
    </form>
  )
}
