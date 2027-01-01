'use client'

import type { JSX } from 'react'
import { Ban, ChevronDown, CircleCheck, CircleDashed, Hand, MessageCircleQuestion, type LucideIcon } from 'lucide-react'
import { GlyphSwap } from '@/components/motion/swap'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useTranslations } from '@/i18n'
import { connectorsCopy } from '@/i18n/namespaces/connectors'
import { CONNECTOR_TOOL_SETTINGS, type ToolSetting } from '@/lib/connectors/vocabulary'
import type { ShownSetting } from '../lib/tool-groups'

const SETTING_ICONS: Record<ShownSetting, LucideIcon> = {
  allow: CircleCheck,
  approval: Hand,
  ask: MessageCircleQuestion,
  blocked: Ban,
  mixed: CircleDashed,
}

export interface ToolSettingMenuProps {
  value: ShownSetting
  subject: string
  label: (setting: string) => string
  onChange: (setting: ToolSetting) => void
  'data-testid'?: string
}

export function ToolSettingMenu({ value, subject, label, onChange, 'data-testid': testId }: ToolSettingMenuProps): JSX.Element {
  const t = useTranslations(connectorsCopy, 'setting')
  const Icon = SETTING_ICONS[value]
  const pick = (next: string): void => {
    const setting = CONNECTOR_TOOL_SETTINGS.find((candidate) => candidate === next)
    if (setting && setting !== value) onChange(setting)
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="text-muted-foreground data-[state=open]:bg-selected shrink-0 gap-1.5 px-2 font-normal"
          aria-label={label(t(value))}
          data-testid={testId}
          data-setting={value}
        >
          <GlyphSwap name={value}>
            <Icon aria-hidden />
          </GlyphSwap>
          {t(value)}
          <ChevronDown className="size-3.5" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuLabel className="text-section phone:block hidden truncate pb-2 font-medium">{subject}</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={value} onValueChange={pick}>
          {CONNECTOR_TOOL_SETTINGS.map((setting) => {
            const SettingIcon = SETTING_ICONS[setting]
            return (
              <DropdownMenuRadioItem key={setting} value={setting} className="items-start" data-testid={`setting-${setting}`}>
                <SettingIcon className="text-muted-foreground mt-0.5" aria-hidden />
                <span className="flex min-w-0 flex-col">
                  <span>{t(setting)}</span>
                  <span className="text-muted-foreground text-xs leading-snug">{t(`hint.${setting}`)}</span>
                </span>
              </DropdownMenuRadioItem>
            )
          })}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
