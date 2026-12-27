import { useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { Globe } from 'lucide-react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { DropdownMenuChoice } from '@/components/ui/dropdown-menu-choice'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

const SIZES = [
  { value: 's', label: 'Small' },
  { value: 'm', label: 'Medium' },
  { value: 'l', label: 'Large' },
]

function Menus(): ReactNode {
  const [size, setSize] = useState('m')
  return (
    <main className="flex gap-8 p-8">
      <DropdownMenu>
        <DropdownMenuTrigger>Menu</DropdownMenuTrigger>
        <DropdownMenuContent className="w-72">
          <DropdownMenuItem>Above</DropdownMenuItem>
          <DropdownMenuChoice icon={Globe} label="Size" value={size} options={SIZES} onValueChange={setSize} />
          <DropdownMenuItem>Below</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Select defaultValue="s">
        <SelectTrigger aria-label="Plain select">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {SIZES.map(({ value, label }) => (
            <SelectItem key={value} value={value}>
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </main>
  )
}

createRoot(document.getElementById('root')!).render(<Menus />)
