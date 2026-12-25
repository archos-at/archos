import * as React from 'react'

import { cn } from '@/lib/utils'

function ButtonGroup({
  className,
  orientation = 'horizontal',
  ...props
}: React.ComponentProps<'div'> & { orientation?: 'horizontal' | 'vertical' }): React.JSX.Element {
  return (
    <div
      data-slot="button-group"
      role="group"
      data-orientation={orientation}
      className={cn(
        'inline-flex items-center rounded-surface border border-border bg-card p-[3px]',
        orientation === 'vertical' && 'flex-col',
        className,
      )}
      {...props}
    />
  )
}

export { ButtonGroup }
