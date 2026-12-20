'use client'

import type { JSX, MouseEvent } from 'react'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { cn } from '@/lib/utils'

const START_ELLIPSIS = '[direction:rtl] truncate text-left'

export function FolderPlace({
  place,
  onOpen,
  className,
  testId,
  tabIndex,
}: {
  place: string
  onOpen?: () => void
  className?: string
  testId?: string
  tabIndex?: number
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const text = <bdi dir="ltr">{place}</bdi>
  if (!onOpen) {
    return (
      <span className={cn('block min-w-0', START_ELLIPSIS, className)} title={place} data-testid={testId}>
        {text}
      </span>
    )
  }
  const press = (event: MouseEvent<HTMLButtonElement>): void => {
    event.stopPropagation()
    onOpen()
  }
  return (
    <button
      type="button"
      onClick={press}
      onPointerDown={(event) => event.stopPropagation()}
      title={place}
      aria-label={t('browser.showInFolderAt', { place })}
      tabIndex={tabIndex}
      data-testid={testId}
      data-attr="files-show-in-folder"
      className={cn(
        'block min-w-0 max-w-full rounded-inline underline-offset-2 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 pointer-coarse:min-h-11',
        START_ELLIPSIS,
        className
      )}
    >
      {text}
    </button>
  )
}
