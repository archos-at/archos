import type { JSX, ReactNode } from 'react'
import { FileWarning, NotebookText, TriangleAlert, type LucideIcon } from 'lucide-react'
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { StatCardIcon, type StatCardIconTone } from '@/components/ui/stat-card'

const ICONS: Readonly<Record<'info' | 'warning' | 'success', LucideIcon>> = { info: NotebookText, warning: FileWarning, success: NotebookText }

export function ImportStep({
  title,
  body,
  tone = 'info',
  children,
  footer,
}: {
  title: string
  body: string
  tone?: Extract<StatCardIconTone, 'info' | 'warning' | 'success'>
  children?: ReactNode
  footer?: ReactNode
}): JSX.Element {
  return (
    <>
      <DialogHeader className="animate-arrive px-4 pt-6 pb-4 pr-12 text-left sm:px-6 sm:pr-12">
        <div className="flex items-start gap-3.5">
          <StatCardIcon icon={ICONS[tone]} tone={tone} />
          <div className="min-w-0 space-y-1.5">
            <DialogTitle className="leading-snug [overflow-wrap:anywhere]">{title}</DialogTitle>
            <DialogDescription className="[overflow-wrap:anywhere]">{body}</DialogDescription>
          </div>
        </div>
      </DialogHeader>
      {children && <div className="animate-arrive min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-2 sm:px-6">{children}</div>}
      {footer && <DialogFooter className="animate-arrive px-4 pt-4 pb-6 sm:flex-wrap sm:px-6">{footer}</DialogFooter>}
    </>
  )
}

export function ImportProblem({ children }: { children: ReactNode }): JSX.Element {
  return (
    <p role="alert" className="text-error flex items-start gap-2 text-sm" data-testid="page-import-problem">
      <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
    </p>
  )
}
