'use client'

import type { ComponentProps, JSX } from 'react'
import * as Parts from '@ui-sdk/react/menu'
import { ChevronRight, Circle } from 'lucide-react'
import { cn } from '@/lib/utils'
import { POPUP_ITEM, POPUP_LABEL, POPUP_LOOK } from './popup-look'
import { keepSheetInView } from './sheet-in-view'

type Styled<Props> = Omit<Props, 'className'> & { className?: string }

const EDGE = 8

/** Outside the page's own fields and wells, so that a press beside the menu is a press beside all of them and the focus goes back where it was. */
const besideThePage = (): HTMLElement | null => (typeof document === 'undefined' ? null : document.body)

export function Menu(props: ComponentProps<typeof Parts.Menu>): JSX.Element {
  return <Parts.Menu presentation="auto" container={besideThePage()} {...props} />
}

export { createMenuController, type MenuController } from '@ui-sdk/react/menu'
export const MenuTrigger = Parts.MenuTrigger
export const MenuRadioGroup = Parts.MenuRadioGroup
export const MenuSub = Parts.MenuSub
export const MenuGroup = Parts.MenuGroup

export function MenuGroupLabel({ className, ...props }: Styled<ComponentProps<typeof Parts.MenuGroupLabel>>): JSX.Element {
  return <Parts.MenuGroupLabel className={cn(POPUP_LABEL, className)} {...props} />
}

export function MenuContent({ className, sideOffset = 4, ...props }: Omit<Styled<ComponentProps<typeof Parts.MenuContent>>, 'ref'>): JSX.Element {
  return <Parts.MenuContent ref={keepSheetInView} sideOffset={sideOffset} collisionPadding={EDGE} className={cn(POPUP_LOOK, 'min-w-32', className)} {...props} />
}

export function MenuSubContent({ className, ...props }: Styled<ComponentProps<typeof Parts.MenuSubContent>>): JSX.Element {
  return <Parts.MenuSubContent collisionPadding={EDGE} className={cn(POPUP_LOOK, 'min-w-32', className)} {...props} />
}

export function MenuItem({ className, destructive, ...props }: Styled<ComponentProps<typeof Parts.MenuItem>>): JSX.Element {
  return (
    <Parts.MenuItem
      destructive={destructive}
      className={cn(POPUP_ITEM, destructive && 'text-destructive data-highlighted:bg-destructive/10 data-highlighted:text-destructive [&_svg]:text-destructive!', className)}
      {...props}
    />
  )
}

export function MenuSubTrigger({ className, children, ...props }: Omit<Styled<ComponentProps<typeof Parts.MenuSubTrigger>>, 'children'> & { children: React.ReactNode }): JSX.Element {
  return (
    <Parts.MenuSubTrigger className={cn(POPUP_ITEM, 'data-open:bg-accent', className)} {...props}>
      {children}
      <ChevronRight className="ml-auto" aria-hidden />
    </Parts.MenuSubTrigger>
  )
}

export function MenuRadioItem({ className, children, ...props }: Omit<Styled<ComponentProps<typeof Parts.MenuRadioItem>>, 'children'> & { children: React.ReactNode }): JSX.Element {
  return (
    <Parts.MenuRadioItem className={cn(POPUP_ITEM, 'pl-8.5', className)} {...props}>
      <Parts.MenuItemIndicator className="absolute left-2.5 flex size-4 items-center justify-center">
        <Circle className="text-foreground size-2 fill-current" aria-hidden />
      </Parts.MenuItemIndicator>
      {children}
    </Parts.MenuRadioItem>
  )
}

export function MenuSeparator({ className, ...props }: Styled<ComponentProps<typeof Parts.MenuSeparator>>): JSX.Element {
  return <Parts.MenuSeparator className={cn('bg-border -mx-1 my-1 h-px', className)} {...props} />
}

export function MenuShortcut({ className, ...props }: Styled<ComponentProps<typeof Parts.MenuShortcut>>): JSX.Element {
  return <Parts.MenuShortcut className={cn('text-muted-foreground ml-auto pl-4 text-xs tracking-widest pointer-coarse:hidden', className)} {...props} />
}
