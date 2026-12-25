'use client'

import * as React from 'react'
import { Loader2 } from 'lucide-react'

import { useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import { cn } from '@/lib/utils'

const spinnerSizeMap = {
  xs: 'size-3.5',
  sm: 'size-4',
  default: 'size-4 lg:size-6',
  lg: 'size-8',
} as const

export interface SpinnerProps extends React.HTMLAttributes<HTMLSpanElement> {
  size?: keyof typeof spinnerSizeMap
  label?: string
}

const Spinner = React.forwardRef<HTMLSpanElement, SpinnerProps>(
  ({ className, size = 'default', label, ...props }, ref) => {
    const t = useTranslations(commonCopy)
    const name = label ?? t('states.loadingName')
    const decorative = props['aria-hidden'] === true || props['aria-hidden'] === 'true'
    return (
      <span
        ref={ref}
        data-slot="spinner"
        role={decorative ? undefined : 'status'}
        aria-label={decorative ? undefined : name}
        className={cn('inline-flex', className)}
        {...props}
      >
        <Loader2
          className={cn('animate-spin motion-reduce:animate-none', spinnerSizeMap[size])}
          aria-hidden="true"
        />
        {decorative ? null : <span className="sr-only">{name}</span>}
      </span>
    )
  }
)
Spinner.displayName = 'Spinner'

export { Spinner }
