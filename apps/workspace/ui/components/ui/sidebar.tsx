'use client'

import * as React from 'react'
import { Slot } from '@radix-ui/react-slot'

import { useIsMobile } from '@/hooks/use-is-mobile'
import { useIsMobileOnceKnown } from '@/hooks/use-is-mobile-once-known'
import { cn } from '@/lib/utils'
import { useReducedMotion } from '@/hooks/use-reduced-motion'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  clampWidth,
  readSidebarMemory,
  rememberFolded,
  rememberWidth,
  SIDEBAR_WIDTH,
  SIDEBAR_WIDTH_MAX,
  SIDEBAR_WIDTH_MIN,
} from '@/components/ui/sidebar-memory'
import { glideFrom, standingBeside, useSidebarFold, type SidebarFold, type StandingBeside } from '@/components/ui/sidebar-fold'
import { useSidebarPeek } from '@/components/ui/sidebar-peek'
import { SidebarDrawerPanel, type SidebarDrawer } from '@/components/ui/sidebar-drawer'

const SIDEBAR_WIDTH_ICON = 64
const SIDEBAR_COLLAPSE_AT = 160
const SIDEBAR_DRAG_SLOP = 4
const SIDEBAR_KEY_STEP = 16
const SIDEBAR_KEY_STEP_COARSE = 64

type SidebarStyle = React.CSSProperties & {
  '--sidebar-width'?: string
  '--sidebar-width-icon'?: string
  '--skeleton-width'?: string
}

type SidebarContextValue = SidebarFold & {
  state: 'expanded' | 'collapsed'
  open: boolean
  setOpen: (open: boolean | ((value: boolean) => boolean)) => void
  isMobile: boolean
  toggleSidebar: () => void
  peek: boolean
  setPeek: (peek: boolean) => void
  width: number
  setWidth: (width: number) => void
  /** The person folded, unfolded or peeked here; before that the rail stands as it was left. */
  moved: boolean
  /** Until this browser's choice is read, the server's open drawing stands. */
  remembered: boolean
}

const SidebarContext = React.createContext<SidebarContextValue | null>(null)

function useSidebar(): SidebarContextValue {
  const context = React.useContext(SidebarContext)
  if (!context) {
    throw new Error('useSidebar must be used within a SidebarProvider.')
  }
  return context
}

function SidebarProvider({
  className,
  style,
  children,
  ...props
}: React.ComponentProps<'div'>): React.JSX.Element {
  const isMobile = useIsMobile()
  const reduceMotion = useReducedMotion()
  const [open, _setOpen] = React.useState(true)
  const [width, _setWidth] = React.useState(SIDEBAR_WIDTH)
  const [remembered, setRemembered] = React.useState(false)
  const [peeking, _setPeek] = React.useState(false)
  const peek = peeking && !open && !isMobile
  const [moved, setMoved] = React.useState(false)
  const { strip, glide } = useSidebarFold(!open && !peek && !isMobile, moved)
  const wrapper = React.useRef<HTMLDivElement>(null)
  const before = React.useRef<StandingBeside | null>(null)
  React.useLayoutEffect(() => {
    glideFrom(before.current)
    before.current = null
  }, [open])

  React.useLayoutEffect(() => {
    const memory = readSidebarMemory()
    _setOpen(memory.open)
    _setWidth(memory.width)
    setRemembered(true)
  }, [])

  const setWidth = React.useCallback((value: number) => {
    _setWidth(clampWidth(value))
  }, [])

  const setOpen = React.useCallback(
    (value: boolean | ((value: boolean) => boolean)) => {
      const openState = typeof value === 'function' ? value(open) : value
      if (openState !== open && !reduceMotion) before.current = standingBeside(wrapper.current)
      setMoved(true)
      _setOpen(openState)
      rememberFolded(!openState)
    },
    [open, reduceMotion],
  )
  const setPeek = React.useCallback((value: boolean): void => {
    if (value) setMoved(true)
    _setPeek(value)
  }, [])

  const toggleSidebar = React.useCallback(() => {
    setOpen((current) => !current)
  }, [setOpen])

  const state = open ? 'expanded' : 'collapsed'

  const contextValue = React.useMemo<SidebarContextValue>(
    () => ({
      state,
      open,
      setOpen,
      isMobile,
      toggleSidebar,
      peek,
      setPeek,
      width,
      setWidth,
      remembered,
      strip,
      glide,
      moved,
    }),
    [state, open, setOpen, isMobile, toggleSidebar, peek, setPeek, width, setWidth, remembered, strip, glide, moved],
  )

  const wrapperStyle: SidebarStyle = {
    '--sidebar-width': remembered ? `${width}px` : `var(--sidebar-width-kept, ${width}px)`,
    '--sidebar-width-icon': `${SIDEBAR_WIDTH_ICON}px`,
    ...style,
  }

  return (
    <SidebarContext.Provider value={contextValue}>
      {/* No tooltip provider of its own: the rail's labels share the app's
          one timing chain, so moving from a rail icon to a toolbar button
          keeps the instant follow-up (`components/ui/tooltip.tsx`). */}
      <div
        ref={wrapper}
        data-slot="sidebar-wrapper"
        style={wrapperStyle}
        className={cn('group/sidebar-wrapper flex min-h-0 w-full', className)}
        {...props}
      >
        {children}
      </div>
    </SidebarContext.Provider>
  )
}


function Sidebar({
  peekOnHover = false,
  drawer,
  className,
  children,
  ...props
}: React.ComponentProps<'div'> & {
  peekOnHover?: boolean
  drawer?: SidebarDrawer
}): React.JSX.Element | null {
  const { state, peek, setPeek, remembered, strip, glide, moved } = useSidebar()
  const peekHandlers = useSidebarPeek(peekOnHover && state === 'collapsed', peek, setPeek)

  if (useIsMobileOnceKnown() === true) {
    return drawer ? <SidebarDrawerPanel drawer={drawer} {...props}>{children}</SidebarDrawerPanel> : null
  }

  return (
    <div
      className="group peer hidden text-sidebar-foreground md:block"
      data-state={state}
      data-collapsible={strip ? 'icon' : ''}
      data-gap={state === 'collapsed' ? 'icon' : ''}
      data-peek={peek || undefined}
      data-glide={glide ?? undefined}
      data-moved={moved || undefined}
      data-over={(state === 'collapsed' && (!strip || glide !== null)) || undefined}
      data-unremembered={remembered ? undefined : ''}
      data-side="left"
      data-slot="sidebar"
    >
      {/* The room the page leaves for the fixed rail. It changes in one step, so the page is laid out once, and the
          page then glides over (`glideFrom`) in step with the rail's edge. */}
      <div
        data-slot="sidebar-gap"
        className={cn(
          'relative w-(--sidebar-width) bg-transparent',
          'group-data-[gap=icon]:w-(--sidebar-width-icon)',
        )}
      />
      <div
        data-slot="sidebar-container"
        className={cn(
          'fixed inset-y-0 left-0 z-10 hidden h-[var(--visual-viewport-bottom,100dvh)] border-r border-sidebar-border md:flex',
          state === 'collapsed' && !peek ? 'w-(--sidebar-width-icon)' : 'w-(--sidebar-width)',
          'group-data-[glide]:transition-[width,box-shadow] group-data-[glide]:duration-base group-data-[glide]:ease-entrance has-data-[resizing]:transition-none',
          'group-data-[over]:z-30 group-data-[peek]:shadow-md',
          className,
        )}
        {...props}
        {...peekHandlers}
      >
        <div
          data-sidebar="sidebar"
          data-slot="sidebar-inner"
          className="h-full w-full overflow-hidden bg-sidebar"
        >
          <div className={cn('flex h-full flex-col', strip ? 'w-full' : 'w-[calc(var(--sidebar-width)-1px)]')}>{children}</div>
        </div>
      </div>
    </div>
  )
}

type RailDrag = {
  startX: number
  startWidth: number
  width: number
  moved: boolean
  collapsed: boolean
}

function SidebarRail({
  className,
  onClick,
  onPointerDown,
  onKeyDown,
  ...props
}: React.ComponentProps<'button'>): React.JSX.Element {
  const { toggleSidebar, setOpen, state, peek, width, setWidth } = useSidebar()
  const [resizing, setResizing] = React.useState(false)
  const dragRef = React.useRef<RailDrag | null>(null)
  const suppressClickRef = React.useRef(false)

  React.useEffect(() => {
    if (!resizing) return

    const handleMove = (event: PointerEvent): void => {
      const drag = dragRef.current
      if (!drag) return
      const delta = event.clientX - drag.startX
      if (Math.abs(delta) > SIDEBAR_DRAG_SLOP) drag.moved = true
      if (!drag.moved) return

      const next = drag.startWidth + delta
      const collapsed = next < SIDEBAR_COLLAPSE_AT
      if (collapsed !== drag.collapsed) {
        drag.collapsed = collapsed
        setOpen(!collapsed)
      }
      if (collapsed) return
      drag.width = clampWidth(next)
      setWidth(drag.width)
    }

    const handleUp = (): void => {
      const drag = dragRef.current
      dragRef.current = null
      setResizing(false)
      if (!drag?.moved) return
      suppressClickRef.current = true
      rememberWidth(drag.width)
    }

    window.addEventListener('pointermove', handleMove)
    window.addEventListener('pointerup', handleUp)
    window.addEventListener('pointercancel', handleUp)
    const { cursor, userSelect } = document.body.style
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'

    return () => {
      window.removeEventListener('pointermove', handleMove)
      window.removeEventListener('pointerup', handleUp)
      window.removeEventListener('pointercancel', handleUp)
      document.body.style.cursor = cursor
      document.body.style.userSelect = userSelect
    }
  }, [resizing, setOpen, setWidth])

  const handlePointerDown = (event: React.PointerEvent<HTMLButtonElement>): void => {
    onPointerDown?.(event)
    suppressClickRef.current = false
    if (event.button !== 0 || event.defaultPrevented) return
    const startWidth = state === 'collapsed' && !peek ? SIDEBAR_WIDTH_ICON : width
    dragRef.current = {
      startX: event.clientX,
      startWidth,
      width: state === 'collapsed' ? width : startWidth,
      moved: false,
      collapsed: state === 'collapsed',
    }
    setResizing(true)
  }

  const handleClick = (event: React.MouseEvent<HTMLButtonElement>): void => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false
      return
    }
    onClick?.(event)
    toggleSidebar()
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>): void => {
    onKeyDown?.(event)
    suppressClickRef.current = false
    if (event.defaultPrevented) return

    const grows = 'ArrowRight'
    const shrinks = 'ArrowLeft'
    if (event.key !== grows && event.key !== shrinks && event.key !== 'Home' && event.key !== 'End') {
      return
    }
    event.preventDefault()

    if (state === 'collapsed') {
      if (event.key === grows || event.key === 'End') setOpen(true)
      return
    }
    if (event.key === shrinks && width <= SIDEBAR_WIDTH_MIN) {
      setOpen(false)
      return
    }

    const step = event.shiftKey ? SIDEBAR_KEY_STEP_COARSE : SIDEBAR_KEY_STEP
    const next =
      event.key === 'Home'
        ? SIDEBAR_WIDTH_MIN
        : event.key === 'End'
          ? SIDEBAR_WIDTH_MAX
          : clampWidth(width + (event.key === grows ? step : -step))
    setWidth(next)
    rememberWidth(next)
  }

  return (
    <button
      type="button"
      data-sidebar="rail"
      data-slot="sidebar-rail"
      data-resizing={resizing || undefined}
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize sidebar"
      aria-valuenow={state === 'collapsed' ? SIDEBAR_WIDTH_ICON : width}
      aria-valuemin={SIDEBAR_WIDTH_ICON}
      aria-valuemax={SIDEBAR_WIDTH_MAX}
      onPointerDown={handlePointerDown}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      title={state === 'collapsed' ? 'Drag or click to expand the sidebar' : 'Drag to resize, click to collapse'}
      className={cn(
        'absolute inset-y-0 -right-4 z-20 hidden w-4 -translate-x-1/2 transition-transform duration-quick ease-out motion-reduce:transition-none after:absolute after:inset-y-0 after:left-1/2 after:w-[2px] hover:after:bg-sidebar-border sm:flex',
        'cursor-col-resize touch-none',
        '[[data-state=collapsed]_&]:cursor-e-resize',
        'data-[resizing]:after:bg-sidebar-border',
        FOCUS_RING,
        className,
      )}
      {...props}
    />
  )
}

function SidebarHeader({ className, ...props }: React.ComponentProps<'div'>): React.JSX.Element {
  return (
    <div data-slot="sidebar-header" data-sidebar="header" className={cn('flex flex-col gap-2 p-2', className)} {...props} />
  )
}

function SidebarFooter({ className, ...props }: React.ComponentProps<'div'>): React.JSX.Element {
  return (
    <div data-slot="sidebar-footer" data-sidebar="footer" className={cn('flex flex-col gap-2 p-2', className)} {...props} />
  )
}

function SidebarContent({ className, ...props }: React.ComponentProps<'div'>): React.JSX.Element {
  return (
    <div
      data-slot="sidebar-content"
      data-sidebar="content"
      className={cn(
        'flex min-h-0 flex-1 flex-col gap-2 overflow-auto group-data-[collapsible=icon]:overflow-hidden',
        className,
      )}
      {...props}
    />
  )
}

function SidebarGroup({ className, ...props }: React.ComponentProps<'div'>): React.JSX.Element {
  return (
    <div
      data-slot="sidebar-group"
      data-sidebar="group"
      className={cn('relative flex w-full min-w-0 flex-col p-2', className)}
      {...props}
    />
  )
}

function SidebarGroupContent({ className, ...props }: React.ComponentProps<'div'>): React.JSX.Element {
  return (
    <div
      data-slot="sidebar-group-content"
      data-sidebar="group-content"
      className={cn('w-full text-sm', className)}
      {...props}
    />
  )
}

function SidebarMenu({ className, ...props }: React.ComponentProps<'ul'>): React.JSX.Element {
  return (
    <ul
      data-slot="sidebar-menu"
      data-sidebar="menu"
      className={cn('flex w-full min-w-0 flex-col gap-1', className)}
      {...props}
    />
  )
}

function SidebarMenuItem({ className, ...props }: React.ComponentProps<'li'>): React.JSX.Element {
  return (
    <li
      data-slot="sidebar-menu-item"
      data-sidebar="menu-item"
      className={cn('group/menu-item relative', className)}
      {...props}
    />
  )
}

const SIDEBAR_MENU_BUTTON =
  'peer/menu-button flex w-full items-center gap-2 overflow-hidden rounded-control p-2 text-left text-sm h-8 transition-colors duration-quick ease-out group-data-[collapsible=icon]:size-8! group-data-[collapsible=icon]:p-2! hover:bg-sidebar-accent hover:text-sidebar-accent-foreground active:bg-sidebar-accent active:text-sidebar-accent-foreground disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 data-[active=true]:bg-sheet data-[active=true]:font-medium data-[active=true]:text-sidebar-accent-foreground data-[state=open]:hover:bg-sidebar-accent data-[state=open]:hover:text-sidebar-accent-foreground [&>span:last-child]:truncate [&>svg]:size-4 [&>svg]:shrink-0'

function SidebarMenuButton({
  asChild = false,
  isActive = false,
  tooltip,
  tooltipWhenExpanded = false,
  className,
  ...props
}: React.ComponentProps<'button'> & {
  asChild?: boolean
  isActive?: boolean
  tooltip?: string | React.ComponentProps<typeof TooltipContent>
  tooltipWhenExpanded?: boolean
}): React.JSX.Element {
  const Comp = asChild ? Slot : 'button'
  const { isMobile, strip } = useSidebar()

  const button = (
    <Comp
      data-slot="sidebar-menu-button"
      data-sidebar="menu-button"
      data-focus-inset=""
      data-active={isActive}
      className={cn(SIDEBAR_MENU_BUTTON, className)}
      {...props}
    />
  )

  if (!tooltip) {
    return button
  }

  const tooltipProps = typeof tooltip === 'string' ? { children: tooltip } : tooltip

  const expanded = !strip
  return (
    <Tooltip delayDuration={expanded && tooltipWhenExpanded ? 700 : undefined}>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent
        side="right"
        align="center"
        hidden={(expanded && !tooltipWhenExpanded) || isMobile}
        {...tooltipProps}
      />
    </Tooltip>
  )
}

export {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  useSidebar,
}
