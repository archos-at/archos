'use client'

import type { ComponentProps, JSX } from 'react'
import * as Parts from '@ui-sdk/react/trigger-menu'
import { cn } from '@/lib/utils'
import { POPUP_ITEM, POPUP_LABEL, POPUP_LOOK } from './popup-look'

type Styled<Props> = Omit<Props, 'className'> & { className?: string }

export { createTriggerMenuController, type EditorChange, type TextEditorAdapter, type TextRange, type TriggerDefinition, type TriggerMenuController, type TriggerMenuSelectDetails } from '@ui-sdk/react/trigger-menu'

export const TriggerMenu = Parts.TriggerMenu
export const TriggerMenuList = Parts.TriggerMenuList
export const TriggerMenuGroup = Parts.TriggerMenuGroup

export function TriggerMenuContent({ className, ...props }: Styled<ComponentProps<typeof Parts.TriggerMenuContent>>): JSX.Element {
  return <Parts.TriggerMenuContent align="start" sideOffset={6} collisionPadding={8} className={cn(POPUP_LOOK, 'max-h-[min(20rem,var(--available-height))] w-80', className)} {...props} />
}

export function TriggerMenuItem({ className, ...props }: Styled<ComponentProps<typeof Parts.TriggerMenuItem>>): JSX.Element {
  return <>{Parts.TriggerMenuItem({ className: cn(POPUP_ITEM, 'min-h-9 cursor-pointer gap-2.5', className), ...props })}</>
}

export function TriggerMenuItemIcon({ className, ...props }: Styled<ComponentProps<typeof Parts.TriggerMenuItemIcon>>): JSX.Element {
  return <Parts.TriggerMenuItemIcon className={cn('flex size-5 shrink-0 items-center justify-center', className)} {...props} />
}

export function TriggerMenuGroupLabel({ className, ...props }: Styled<ComponentProps<typeof Parts.TriggerMenuGroupLabel>>): JSX.Element {
  return <Parts.TriggerMenuGroupLabel className={cn(POPUP_LABEL, className)} {...props} />
}

export function TriggerMenuEmpty({ className, ...props }: Styled<ComponentProps<typeof Parts.TriggerMenuEmpty>>): JSX.Element {
  return <Parts.TriggerMenuEmpty className={cn('text-muted-foreground px-2.5 py-2 text-sm empty:p-0', className)} {...props} />
}

export function TriggerMenuStatus({ className, ...props }: Styled<ComponentProps<typeof Parts.TriggerMenuStatus>>): JSX.Element {
  return <Parts.TriggerMenuStatus className={cn('sr-only', className)} {...props} />
}
