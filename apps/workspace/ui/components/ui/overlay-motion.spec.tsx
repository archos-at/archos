import { describe, expect, test } from 'vitest'
import { render, screen } from '@/test-utils'
import { Dialog, DialogContent, DialogTitle } from './dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from './dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from './popover'
import { Sheet, SheetContent, SheetTitle } from './sheet'
import { SidebarDrawerPanel } from './sidebar-drawer'

const HELD = 'data-[state=closed]:fill-mode-forwards'

const OVERLAYS = {
  dialog: <Dialog open><DialogContent aria-describedby={undefined}><DialogTitle>Title</DialogTitle></DialogContent></Dialog>,
  sheet: <Sheet open><SheetContent aria-describedby={undefined}><SheetTitle>Title</SheetTitle></SheetContent></Sheet>,
  drawer: <SidebarDrawerPanel side="left" drawer={{ open: true, onOpenChange: () => {}, label: 'Title', page: '/' }}>rail</SidebarDrawerPanel>,
  popover: <Popover open><PopoverTrigger /><PopoverContent role="dialog">body</PopoverContent></Popover>,
  menu: <DropdownMenu open><DropdownMenuTrigger /><DropdownMenuContent>body</DropdownMenuContent></DropdownMenu>,
}

describe('an overlay on its way out never shows open again before it is gone', () => {
  test.each(Object.entries(OVERLAYS))('%s holds the last frame of its exit', (name, overlay) => {
    render(overlay)
    expect(screen.getByRole(name === 'menu' ? 'menu' : 'dialog')).toHaveClass(HELD)
  })
})
