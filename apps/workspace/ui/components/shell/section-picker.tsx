'use client'

import type { JSX } from 'react'
import Link from 'next/link'
import { Check, ChevronsUpDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CountPill } from '@/components/ui/count-pill'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { SectionNavItem } from './section-nav'

/** On a phone: the open place by name, and all of them in one sheet. */
export function SectionPicker({
  label,
  items,
  isActive,
}: {
  label: string
  items: readonly SectionNavItem[]
  isActive: (href: string) => boolean
}): JSX.Element {
  const current = items.find((item) => isActive(item.href))
  const CurrentIcon = current?.icon
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="secondary"
          className="phone:flex hidden h-11 w-full justify-start px-3 font-medium"
          aria-label={current ? `${label}: ${current.label}` : label}
          data-testid="section-picker"
        >
          {CurrentIcon && <CurrentIcon className="text-muted-foreground size-4" aria-hidden />}
          <span className="min-w-0 truncate">{current?.label ?? label}</span>
          <ChevronsUpDown className="text-muted-foreground ml-auto size-4" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64" aria-label={label}>
        {items.map((item) => {
          const active = item === current
          return (
            <DropdownMenuItem key={item.key} asChild>
              <Link href={item.href} replace aria-current={active ? 'page' : undefined} className={active ? 'font-medium' : undefined}>
                <item.icon className="text-muted-foreground size-4" aria-hidden />
                <span className="min-w-0 truncate">{item.label}</span>
                {item.count != null && item.count > 0 && <CountPill tone="muted" count={item.count} aria-label={item.countLabel} />}
                {active && <Check className="ml-auto size-4" aria-hidden />}
              </Link>
            </DropdownMenuItem>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
