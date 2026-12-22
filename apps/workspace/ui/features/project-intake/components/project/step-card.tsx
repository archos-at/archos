import type { ComponentProps, JSX, ReactNode } from 'react'
import { useId } from 'react'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { personInitials } from '@/components/ui/avatar-identity'
import { cn } from '@/lib/utils'

export function StepCard({
  title,
  intro,
  prominent = false,
  aside,
  children,
  className,
  ...props
}: { title: string; intro?: string; prominent?: boolean; aside?: ReactNode; children: ReactNode } & Omit<ComponentProps<'section'>, 'title'>): JSX.Element {
  const id = useId()
  return (
    <section aria-labelledby={id} className={cn('bg-card text-card-foreground min-w-0 rounded-surface shadow-xs', className)} {...props}>
      <div className={cn('px-4 sm:px-5', prominent ? 'pb-4 pt-5' : 'flex min-h-[52px] items-center justify-between gap-3 py-2.5')}>
        <div className="flex items-center gap-2.5">
          <h2 id={id} className={prominent ? 'text-xl font-medium' : 'text-base font-medium'}>
            {title}
          </h2>
          {prominent && aside}
        </div>
        {!prominent && aside}
        {intro && <p className="text-muted-foreground mt-1.5 text-pretty text-sm">{intro}</p>}
      </div>
      {children}
    </section>
  )
}

export function StepCardRow({ className, ...props }: ComponentProps<'div'>): JSX.Element {
  return <div className={cn('border-border/60 flex items-center gap-3 border-t px-4 py-3 sm:px-5', className)} {...props} />
}

export function FactRow({ label, stacked = false, children, ...props }: { label: string; stacked?: boolean; children: ReactNode } & Omit<ComponentProps<'div'>, 'children'>): JSX.Element {
  return (
    <StepCardRow className={cn('items-start', stacked && 'flex-col gap-2')} {...props}>
      <dt className="text-muted-foreground w-[104px] shrink-0 pt-px text-sm">{label}</dt>
      <dd className="min-w-0 flex-1 text-[15px] leading-[1.45] [overflow-wrap:anywhere]">{children}</dd>
    </StepCardRow>
  )
}

export function PersonDisc({ name, tone }: { name: string; tone: 'you' | 'member' | 'external' | 'former' }): JSX.Element {
  return (
    <Avatar aria-hidden className="size-8">
      <AvatarFallback
        className={cn(
          'text-xs font-medium',
          tone === 'you' && 'bg-primary text-primary-foreground',
          tone === 'member' && 'bg-muted text-foreground',
          tone === 'external' && 'bg-card text-muted-foreground border-border border border-dashed',
          tone === 'former' && 'bg-muted text-muted-foreground'
        )}
      >
        {personInitials(name.replace(/^((Mag|DI|Dr|Ing|Arch|arch|Prof|DDI|BSc|MSc)\.?\s+)+/u, ''))}
      </AvatarFallback>
    </Avatar>
  )
}
