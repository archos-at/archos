import { useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { toast } from 'sonner'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { PageBehind } from '@/components/ui/page-behind'
import { Toaster } from '@/components/ui/sonner'
import { useHoverPopover } from '@/hooks/use-hover-popover'
import '../app/page-behind.css'

function FieldWithSuggestions(): ReactNode {
  const field = useRef<HTMLDivElement>(null)
  const [sent, setSent] = useState(0)
  return (
    <Popover defaultOpen={location.hash === '#suggestions'}>
      <PopoverAnchor asChild>
        <div ref={field}>
          <button type="button" data-testid="send" onClick={() => setSent(sent + 1)}>
            Sent {sent}
          </button>
        </div>
      </PopoverAnchor>
      <PopoverContent
        onOpenAutoFocus={(event) => event.preventDefault()}
        onInteractOutside={(event) => {
          if (event.target instanceof Node && field.current?.contains(event.target)) event.preventDefault()
        }}
      >
        Suggestions
      </PopoverContent>
    </Popover>
  )
}

function Marker(): ReactNode {
  const peek = useHoverPopover()
  return (
    <Popover open={peek.open} onOpenChange={peek.onOpenChange}>
      <PopoverAnchor asChild>
        <button type="button" data-testid="marker" {...peek.triggerProps}>
          Marker
        </button>
      </PopoverAnchor>
      <PopoverContent {...peek.contentProps}>Preview</PopoverContent>
    </Popover>
  )
}

function LongPage(): ReactNode {
  const [presses, setPresses] = useState(0)
  const [undone, setUndone] = useState(0)
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger>Menu</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>Open</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Select>
        <SelectTrigger aria-label="Select">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="one">One</SelectItem>
        </SelectContent>
      </Select>
      <Popover>
        <PopoverTrigger>Popover</PopoverTrigger>
        <PopoverContent>Inside</PopoverContent>
      </Popover>
      <FieldWithSuggestions />
      <Marker />
      <button type="button" data-testid="notify" onClick={() => toast('Moved', { duration: Infinity, action: { label: 'Undo', onClick: () => setUndone(undone + 1) } })}>
        Undone {undone}
      </button>
      <button type="button" data-testid="behind" style={{ position: 'fixed', right: 0, bottom: 0 }} onClick={() => setPresses(presses + 1)}>
        {presses}
      </button>
      <ul>
        {Array.from({ length: 1000 }, (_, row) => (
          <li key={row}>Row {row}</li>
        ))}
      </ul>
    </>
  )
}

const root = document.getElementById('root')
if (root)
  createRoot(root).render(
    <>
      <PageBehind>
        <LongPage />
      </PageBehind>
      <Toaster />
    </>,
  )
