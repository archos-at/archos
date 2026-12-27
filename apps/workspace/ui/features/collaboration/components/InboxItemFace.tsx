'use client'

import type { JSX } from 'react'
import {
  AlertTriangle,
  AtSign,
  CheckCircle2,
  Clock,
  HardDrive,
  Laptop,
  Layers,
  Mail,
  MailCheck,
  MailClock,
  MailPlus,
  MailWarning,
  MailX,
  Megaphone,
  MessageSquare,
  ShieldAlert,
  UserPlus,
  type LucideIcon,
} from 'lucide-react'

import { inboxTypePresentation, UNKNOWN_TYPE_PRESENTATION, type InboxItemView, type InboxTypePresentation } from '@/lib/inbox/types'
import { AgentGlyph } from '@/components/ui/agent-glyph'
import { PersonAvatar } from '@/components/ui/avatar-stack'

const ICONS: Record<Exclude<InboxTypePresentation['icon'], 'agent'>, LucideIcon> =
  {
    'at-sign': AtSign,
    'message-square': MessageSquare,
    'user-plus': UserPlus,
    'check-circle': CheckCircle2,
    'hard-drive': HardDrive,
    laptop: Laptop,
    'alert-triangle': AlertTriangle,
    clock: Clock,
    layers: Layers,
    megaphone: Megaphone,
    'shield-alert': ShieldAlert,
    mail: Mail,
    'mail-clock': MailClock,
    'mail-check': MailCheck,
    'mail-x': MailX,
    'mail-warning': MailWarning,
    'mail-plus': MailPlus,
  }

export function InboxItemFace({ item }: { item: InboxItemView }): JSX.Element {
  const presentation = inboxTypePresentation(item.type) ?? UNKNOWN_TYPE_PRESENTATION
  if (presentation.icon === 'agent') return <AgentGlyph size="md" tone="outline" />
  if (item.actorUserId && item.actorName) {
    return <PersonAvatar person={{ userId: item.actorUserId, name: item.actorName }} size="sm" />
  }
  const Icon = ICONS[presentation.icon]
  return (
    <span className="flex size-7 items-center justify-center rounded-full bg-muted text-muted-foreground">
      <Icon className="size-3.5" />
    </span>
  )
}
