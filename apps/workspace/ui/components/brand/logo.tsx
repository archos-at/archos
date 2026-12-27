import { type FC } from 'react'
import { PRODUCT_NAME } from '@/lib/brand'
import { cn } from '@/lib/utils'

interface LogoProps {
  size?: 'small' | 'medium' | 'large'
  className?: string
}

const wordmarkSize: Record<NonNullable<LogoProps['size']>, string> = {
  small: 'text-base',
  medium: 'text-xl',
  large: 'text-[32px]',
}

export const Logo: FC<LogoProps> = ({ size = 'medium', className }) => {
  return (
    <span className={cn('inline-flex items-center', className)} role="img" aria-label={PRODUCT_NAME}>
      <span
        className={cn(
          'font-logo font-semibold uppercase leading-none tracking-[-0.02em] text-foreground',
          wordmarkSize[size],
        )}
      >
        {PRODUCT_NAME}
      </span>
    </span>
  )
}
