'use client'

import { useState, type FC } from 'react'
import {
  BookOpen,
  Boxes,
  FolderOpen,
  FolderSearch,
  Globe,
  LayoutGrid,
  Plug,
  Ruler,
  Scale,
  ScanSearch,
  Search,
  type LucideIcon,
} from 'lucide-react'
import { ConnectorIcon } from '@/components/ui/connector-icon'
import { connectorIconPath } from '@/lib/connectors/icon-path'
import type { ActionVerb, StoredAction } from '@/lib/conversations/message-provenance'
import { cn } from '@/lib/utils'
import { isConnectorStep } from '../../lib/workspace-operations'

const VERB_ICONS: Record<ActionVerb, LucideIcon> = {
  search: Search,
  list: FolderOpen,
  read: BookOpen,
  look: ScanSearch,
  lookup: FolderSearch,
  law: Scale,
  web: Globe,
  model: Boxes,
  workspace: LayoutGrid,
  measure: Ruler,
}

export const StepIcon: FC<{ action: StoredAction; className: string }> = ({ action, className }) => {
  const { connectorId, title, verb } = action
  const [withoutPicture, setWithoutPicture] = useState<string | null>(null)
  if (isConnectorStep(action) && connectorId && (title || withoutPicture !== connectorId)) {
    return (
      <span className="contents" onErrorCapture={() => setWithoutPicture(connectorId)}>
        <ConnectorIcon name={title ?? ''} src={connectorIconPath(connectorId)} size={16} className={className} />
      </span>
    )
  }
  const Icon = isConnectorStep(action) ? Plug : VERB_ICONS[verb]
  return <Icon aria-hidden strokeWidth={1.8} className={cn('text-muted-foreground shrink-0', className)} />
}
