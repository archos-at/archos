'use client'

import * as React from 'react'
import * as ToggleGroupPrimitive from '@radix-ui/react-toggle-group'
import { type VariantProps } from 'class-variance-authority'

import { cn } from '@/lib/utils'
import { toggleVariants } from '@/components/ui/toggle'
import { motion, motionQuick, springGlide } from '@/components/motion'

type ToggleGroupContextValue = VariantProps<typeof toggleVariants> & {
  segmented: boolean
  groupValue: string | string[] | undefined
  pillId: string
  wraps: boolean
}

const ToggleGroupContext = React.createContext<ToggleGroupContextValue>({
  size: 'default',
  variant: 'default',
  segmented: false,
  groupValue: undefined,
  pillId: 'toggle-pill',
  wraps: false,
})

const ToggleGroup = React.forwardRef<
  React.ElementRef<typeof ToggleGroupPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof ToggleGroupPrimitive.Root> &
    VariantProps<typeof toggleVariants> & {
      segmented?: boolean
      /** On more than one line the pill changes place without travelling across the labels between. */
      wraps?: boolean
    }
>(
  (
    {
      className,
      variant,
      size,
      segmented = false,
      wraps = false,
      children,
      value,
      defaultValue,
      onValueChange,
      ...props
    },
    ref
  ) => {
    type Value = string | string[] | undefined
    const pillId = React.useId()
    const [uncontrolled, setUncontrolled] = React.useState<Value>(defaultValue)
    const resolved: Value = value !== undefined ? value : uncontrolled
    const handleValueChange = React.useCallback(
      (next: string | string[]) => {
        if (value === undefined) setUncontrolled(next)
        ;(onValueChange as ((next: string | string[]) => void) | undefined)?.(next)
      },
      [value, onValueChange]
    )
    const rootProps = {
      ...props,
      value: resolved,
      onValueChange: handleValueChange,
      ...(value === undefined ? { defaultValue } : null),
    } as React.ComponentPropsWithoutRef<typeof ToggleGroupPrimitive.Root>
    return (
      <ToggleGroupPrimitive.Root
        ref={ref}
        data-slot="toggle-group"
        className={cn(
          'flex items-center',
          segmented
            ? // A segment cluster HUGS its segments. `flex` alone is
              cn('w-fit max-w-full gap-0 rounded-[6px] bg-desk p-0.5', wraps ? 'relative flex-wrap overflow-visible' : 'overflow-x-auto scrollbar-hide')
            : 'flex-wrap gap-1.5',
          className
        )}
        {...rootProps}
      >
        <ToggleGroupContext.Provider
          value={{ variant, size, segmented, groupValue: resolved, pillId, wraps }}
        >
          {children}
        </ToggleGroupContext.Provider>
      </ToggleGroupPrimitive.Root>
    )
  }
)
ToggleGroup.displayName = ToggleGroupPrimitive.Root.displayName

const SEGMENTED_PILL_BG: Record<string, string> = {
  default: 'bg-sheet shadow-thumb',
  outline: 'bg-card',
  inverted: 'bg-foreground',
}

const ToggleGroupItem = React.forwardRef<
  React.ElementRef<typeof ToggleGroupPrimitive.Item>,
  React.ComponentPropsWithoutRef<typeof ToggleGroupPrimitive.Item> & VariantProps<typeof toggleVariants>
>(({ className, children, variant, size, value, ...props }, ref) => {
  const context = React.useContext(ToggleGroupContext)
  const resolvedVariant = context.variant ?? variant ?? 'default'
  const isActive =
    context.segmented &&
    value !== undefined &&
    (Array.isArray(context.groupValue)
      ? context.groupValue.includes(value)
      : context.groupValue === value)
  return (
    <ToggleGroupPrimitive.Item
      ref={ref}
      value={value}
      data-slot="toggle-group-item"
      data-focus-inset={context.segmented ? '' : undefined}
      className={cn(
        toggleVariants({
          variant: context.variant ?? variant,
          size: context.size ?? size,
        }),
        context.segmented &&
          'relative isolate data-[state=off]:z-[1] hover:bg-transparent data-[state=off]:hover:bg-hover data-[state=on]:bg-transparent data-[state=on]:shadow-none focus-visible:ring-inset focus-visible:ring-offset-0',
        'shrink-0',
        className
      )}
      {...props}
    >
      {isActive && (
        <motion.span
          layoutId={context.wraps ? undefined : context.pillId}
          initial={context.wraps ? { opacity: 0 } : false}
          animate={{ opacity: 1 }}
          layoutDependency={context.groupValue}
          aria-hidden
          data-slot="toggle-pill"
          data-pill-id={context.pillId}
          className={cn(
            'absolute inset-0 -z-10 rounded-[inherit]',
            SEGMENTED_PILL_BG[resolvedVariant] ?? SEGMENTED_PILL_BG.default
          )}
          transition={context.wraps ? motionQuick : { ...springGlide, opacity: motionQuick }}
        />
      )}
      {children}
    </ToggleGroupPrimitive.Item>
  )
})
ToggleGroupItem.displayName = ToggleGroupPrimitive.Item.displayName

export { ToggleGroup, ToggleGroupItem }
