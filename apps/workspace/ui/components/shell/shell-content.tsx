import type { JSX } from 'react'
import { type ComponentProps } from 'react'
import { cn } from '@/lib/utils'

export type ShellContentWidth = 'column' | 'page'

export interface ShellContentProps extends ComponentProps<'div'> {
  width?: ShellContentWidth
  fill?: boolean
}

/** Title and left edge stand where a project's section head puts them, so nothing jumps between pages. */
export function ShellContent({
  width = 'column',
  fill = false,
  className,
  children,
  ...rest
}: ShellContentProps): JSX.Element {
  return (
    <div className={cn('@container/section w-full', fill && 'h-full min-h-0')}>
      <div
        data-shell-content={width}
        className={cn(
          'listing-container px-4 md:px-8 md:pt-4',
          width === 'column' && '[&>*]:max-w-4xl',
          fill ? 'flex h-full min-h-0 flex-col max-md:pb-4 max-md:pt-1 md:pb-6' : 'pb-6 max-md:pt-2 md:pb-10',
          className
        )}
        {...rest}
      >
        {children}
      </div>
    </div>
  )
}
