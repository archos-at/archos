'use client'

import { Sparkles, X } from 'lucide-react'
import { Arrival } from '@/components/motion/height-arrival'
import { Button } from '@/components/ui/button'
import { SearchField } from '@/components/ui/search-field'
import { Spinner } from '@/components/ui/spinner'
import type { ControlSize } from '@/components/ui/control-height'
import { cn } from '@/lib/utils'

interface FileSearchFieldProps {
  value: string
  onChange: (value: string) => void
  onSubmit: () => void
  onClear: () => void
  placeholder: string
  searchLabel: string
  resetLabel: string
  runButton?: { label: string; isSearching: boolean }
  className?: string
  size?: ControlSize
}

interface FileSearchBannerProps {
  isSearching: boolean
  bannerText: string
  resetSemanticLabel: string
  onResetSemantic: () => void
  bannerTestId: string
}

/** The search's box in a tool row, the same on every place of the Ablage and the Bürobibliothek: it flexes up to 576px from the row's start, the place's own tools at the row's end. */
export const TOOL_ROW_SEARCH_CLASS = 'min-w-40 max-w-xl flex-1'

type FileSearchBarProps = Omit<FileSearchFieldProps, 'runButton'> &
  FileSearchBannerProps & {
    canSearch: boolean
    runLabel: string
    semanticActive: boolean
  }

export function FileSearchField({
  value,
  onChange,
  onSubmit,
  onClear,
  placeholder,
  searchLabel,
  resetLabel,
  runButton,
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
          if (event.key !== 'Escape' || value === '') return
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
      {runButton && (
        <Button
          type="submit"
          size="sm"
          variant="secondary"
          className="shrink-0 gap-1.5"
          disabled={value.trim() === '' || runButton.isSearching}
        >
          <span className="flex size-3.5 shrink-0 items-center justify-center">
            {runButton.isSearching ? (
              <Spinner size="xs" label={runButton.label} className="text-current" />
            ) : (
              <Sparkles className="size-3.5" aria-hidden />
            )}
          </span>
          {runButton.label}
        </Button>
      )}
    </form>
  )
}

export function FileSearchBanner({
  isSearching,
  bannerText,
  resetSemanticLabel,
  onResetSemantic,
  bannerTestId,
}: FileSearchBannerProps) {
  return (
    <div
      className="flex min-h-9 shrink-0 items-center gap-2 bg-primary/5 px-4 py-2 text-xs"
      role="status"
      data-testid={bannerTestId}
    >
      <span className="flex size-3.5 shrink-0 items-center justify-center">
        {isSearching ? (
          <Spinner size="xs" className="text-primary" />
        ) : (
          <Sparkles className="size-3.5 text-primary" aria-hidden />
        )}
      </span>
      <span className="min-w-0 flex-1 truncate text-foreground">{bannerText}</span>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="shrink-0 gap-1.5"
        onClick={onResetSemantic}
      >
        <X className="size-3.5" aria-hidden />
        {resetSemanticLabel}
      </Button>
    </div>
  )
}

export function FileSearchBar({ semanticActive, canSearch, runLabel, ...props }: FileSearchBarProps) {
  return (
    <>
      {/* 95% + `backdrop-blur` is a frosted sticky band, not a hand-derived
          surface: the list has to stay faintly visible scrolling under it.
          `shrink-0` on both bands says the same thing the chip row now says:
          chrome above a listing never absorbs the listing's overflow. */}
      <div className="sticky top-0 z-10 shrink-0 bg-background px-4 py-2.5">
        <FileSearchField
          {...props}
          runButton={canSearch ? { label: runLabel, isSearching: props.isSearching } : undefined}
        />
      </div>

      <Arrival>
        {semanticActive && <FileSearchBanner {...props} />}
      </Arrival>
    </>
  )
}
