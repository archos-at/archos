import type { JSX, ReactNode } from 'react'
import Link from 'next/link'
import { ChevronRight, type LucideIcon } from 'lucide-react'
import { Item, ItemContent } from '@/components/ui/item'
import { ROW_HAIRLINE_LINE } from '@/components/ui/row-hairline'
import { SectionLabel } from '@/components/ui/section-label'
import { cn } from '@/lib/utils'

export function SettingsGroup({
  title,
  label = title,
  children,
  'data-testid': testId,
}: {
  title?: string
  /** Its name for a screen reader, where no title is drawn. */
  label?: string
  children: ReactNode
  'data-testid'?: string
}): JSX.Element {
  return (
    <section aria-label={label} className="flex min-w-0 flex-col gap-2" data-testid={testId}>
      {title && (
        <SectionLabel as="h2" className="px-4">
          {title}
        </SectionLabel>
      )}
      <ul className="bg-card shadow-xs overflow-hidden rounded-surface [&>li:last-child>*]:after:hidden">{children}</ul>
    </section>
  )
}

export interface SettingsRowProps {
  label: string
  value?: ReactNode
  /** What the value leaves out, on lines of its own under the label. */
  detail?: ReactNode
  icon?: LucideIcon
  tone?: 'default' | 'destructive'
  href?: string
  onClick?: () => void
  disabled?: boolean
  'data-attr'?: string
  'data-testid'?: string
}

/** One line of a settings page: a name, what it is set to, and a chevron where it opens something. */
export function SettingsRow({
  label,
  value,
  detail,
  icon: Icon,
  tone = 'default',
  href,
  onClick,
  disabled = false,
  'data-attr': attr,
  'data-testid': testId,
}: SettingsRowProps): JSX.Element {
  const opens = href !== undefined || (onClick !== undefined && !Icon)
  const inner = (
    <>
      {Icon && <Icon className={cn('size-4 shrink-0', tone === 'default' && 'text-muted-foreground')} aria-hidden />}
      <ItemContent className="flex flex-col gap-0.5">
        <span className="flex min-w-0 items-baseline justify-between gap-4">
          <span className="shrink-0">{label}</span>
          {value !== undefined && (
            <span className="text-muted-foreground min-w-0 truncate tabular-nums">
              {typeof value === 'string' || typeof value === 'number' ? <span className="inline-block max-w-full truncate align-bottom">{value}</span> : value}
            </span>
          )}
        </span>
        {detail && <span className={cn('text-muted-foreground text-pretty text-[13px]/5', opens && 'line-clamp-2')}>{detail}</span>}
      </ItemContent>
      {opens && <ChevronRight className="text-muted-foreground/60 size-4 shrink-0" aria-hidden />}
    </>
  )
  const className = cn(
    ROW_HAIRLINE_LINE,
    'min-h-12 w-full gap-2.5 text-sm',
    Icon ? '[--row-text:2.625rem]' : '[--row-text:1rem]',
    tone === 'destructive' && 'text-destructive'
  )

  return (
    <li>
      {href !== undefined ? (
        <Item asChild className={className}>
          <Link href={href} data-testid={testId} data-attr={attr}>
            {inner}
          </Link>
        </Item>
      ) : onClick ? (
        <Item asChild className={className}>
          <button type="button" onClick={onClick} disabled={disabled} data-testid={testId} data-attr={attr}>
            {inner}
          </button>
        </Item>
      ) : (
        <Item className={cn(className, 'hover:bg-transparent')} data-testid={testId}>
          {inner}
        </Item>
      )}
    </li>
  )
}
