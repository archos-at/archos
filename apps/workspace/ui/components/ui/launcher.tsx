'use client'

import type { ComponentProps, JSX, ReactNode } from 'react'
import Link from 'next/link'
import type { LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from './button'

const LAUNCHER = 'text-muted-foreground hover:text-foreground max-w-full font-normal pointer-coarse:h-11'

type Face = { icon: LucideIcon; children: ReactNode; 'data-attr': string }

export function LauncherLink({ icon: Icon, children, className, 'data-attr': label, ...props }: Face & ComponentProps<typeof Link>): JSX.Element {
  return (
    <Button asChild data-attr={label} variant="secondary" size="sm" className={cn(LAUNCHER, className)}>
      <Link {...props}>
        <Icon aria-hidden />
        <span className="truncate">{children}</span>
      </Link>
    </Button>
  )
}

export function LauncherButton({ icon: Icon, children, className, 'data-attr': label, ...props }: Face & ComponentProps<typeof Button>): JSX.Element {
  return (
    <Button type="button" data-attr={label} variant="secondary" size="sm" className={cn(LAUNCHER, className)} {...props}>
      <Icon aria-hidden />
      <span className="truncate">{children}</span>
    </Button>
  )
}
