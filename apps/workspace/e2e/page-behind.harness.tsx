import { useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { PageBehind } from '@/components/ui/page-behind'
import '../app/page-behind.css'

function LongPage(): ReactNode {
  const [presses, setPresses] = useState(0)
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
    <PageBehind>
      <LongPage />
    </PageBehind>,
  )
