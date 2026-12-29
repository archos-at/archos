import { createRoot } from 'react-dom/client'
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from '@/components/ui/context-menu'

const ENTRIES = ['Open', 'Rename', 'Move', 'Copy', 'Download', 'Share', 'Delete']

createRoot(document.getElementById('root')!).render(
  <ContextMenu>
    <ContextMenuTrigger className="fixed inset-0" data-testid="ground" />
    <ContextMenuContent className="w-56">
      {ENTRIES.map((entry) => (
        <ContextMenuItem key={entry}>{entry}</ContextMenuItem>
      ))}
    </ContextMenuContent>
  </ContextMenu>
)
