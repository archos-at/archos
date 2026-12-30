import * as React from 'react'

import { FIELD_FOCUS_RING } from '@/components/ui/focus-ring'
import { cn } from '@/lib/utils'

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  /** What Ctrl+Enter does. In a form it presses the form's own button, so only a field outside of one names it. */
  onCommit?: () => void
}

const submitButtonOf = (field: HTMLTextAreaElement): HTMLButtonElement | null =>
  field.form?.querySelector<HTMLButtonElement>('button[type="submit"]') ?? null

const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, onKeyDown, onCommit, ...props }, ref) => {
    const commitWithKeys = (event: React.KeyboardEvent<HTMLTextAreaElement>): void => {
      onKeyDown?.(event)
      if (event.defaultPrevented || event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return
      const button = onCommit ? null : submitButtonOf(event.currentTarget)
      if (!onCommit && !button) return
      event.preventDefault()
      event.stopPropagation()
      if (onCommit) onCommit()
      else button?.click()
    }
    return (
      <textarea
        data-slot="textarea"
        ref={ref}
        onKeyDown={commitWithKeys}
        className={cn(
          'border-input placeholder:text-muted-foreground flex field-sizing-content min-h-16 w-full rounded-control border bg-input-background px-3.5 py-2.5 text-sm transition-[color,opacity] duration-quick ease-out motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-50 pointer-coarse:text-base',
          FIELD_FOCUS_RING,
          'aria-invalid:border-destructive',
          className
        )}
        {...props}
      />
    )
  }
)
Textarea.displayName = 'Textarea'

export { Textarea }
