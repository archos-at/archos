'use client'

import type { JSX } from 'react'
import { ChevronRight, Eraser } from 'lucide-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { FOCUS_RING_INSET } from '@/components/ui/focus-ring'
import { ROW_HAIRLINE } from '@/components/ui/row-hairline'
import { useTranslations } from '@/i18n'
import { connectorsCopy } from '@/i18n/namespaces/connectors'
import { toolTitleOf } from '@/lib/connectors/tool-title'
import type { ToolSetting } from '@/lib/connectors/vocabulary'
import type { ConnectorToolView } from '@/lib/connectors/wire'
import { cn } from '@/lib/utils'
import { sharedSetting, toolsByGroup, type GroupedTools } from '../lib/tool-groups'
import { ToolSettingMenu } from './tool-setting-menu'

export type ChangeSetting = (tools: string[], setting: ToolSetting) => void

export interface ConnectorToolsProps {
  tools: readonly ConnectorToolView[]
  onChange: ChangeSetting
}

export function ConnectorTools({ tools, onChange }: ConnectorToolsProps): JSX.Element {
  return (
    <div className="flex flex-col gap-8">
      {toolsByGroup(tools).map((entry) => (
        <ToolGroupSection key={entry.group} {...entry} onChange={onChange} />
      ))}
    </div>
  )
}

function ToolGroupSection({ group, tools, onChange }: GroupedTools & { onChange: ChangeSetting }): JSX.Element {
  const t = useTranslations(connectorsCopy)
  const headingId = `connector-tools-${group}`
  const name = t(`tools.group.${group}`)
  return (
    <section aria-labelledby={headingId} data-testid={headingId}>
      <div className="flex min-h-9 items-center justify-between gap-3 pb-1.5 pr-1.5">
        <h4 id={headingId} className="min-w-0 text-sm font-medium">
          {name} <span className="text-muted-foreground font-normal tabular-nums">{tools.length}</span>
        </h4>
        <ToolSettingMenu
          value={sharedSetting(tools)}
          subject={name}
          label={(setting) => t('setting.groupLabel', { setting, group: name })}
          onChange={(setting) => onChange(tools.map((tool) => tool.name), setting)}
          data-testid={`group-setting-${group}`}
        />
      </div>
      <ul className="bg-sheet rounded-surface overflow-hidden shadow-sm">
        {tools.map((tool) => (
          <ToolRow key={tool.name} tool={tool} onChange={onChange} />
        ))}
      </ul>
    </section>
  )
}

function ToolRow({ tool, onChange }: { tool: ConnectorToolView; onChange: ChangeSetting }): JSX.Element {
  const t = useTranslations(connectorsCopy)
  const title = toolTitleOf(tool)
  return (
    <Collapsible asChild>
      <li className={cn(ROW_HAIRLINE, '[--row-text:2.25rem]')} data-testid="connector-tool">
        <div className="has-[>[data-slot=tool-trigger]:hover]:bg-hover duration-snap flex min-h-11 items-center gap-1 pr-1.5 transition-colors ease-out motion-reduce:transition-none">
          <CollapsibleTrigger
            data-slot="tool-trigger"
            className={cn('group/tool flex min-w-0 flex-1 items-center gap-2 self-stretch py-2 pl-3 pr-2 text-left text-sm', FOCUS_RING_INSET)}
          >
            <ChevronRight
              className="text-muted-foreground duration-quick size-4 shrink-0 transition-transform ease-out group-data-[state=open]/tool:rotate-90 motion-reduce:transition-none"
              aria-hidden
            />
            <span className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5">
              <span className="min-w-0 [overflow-wrap:anywhere]">{title}</span>
              {tool.overwrites && (
                <span className="text-meta text-muted-foreground inline-flex items-center gap-1">
                  <Eraser className="text-error size-3.5 shrink-0" aria-hidden />
                  {t('tools.overwrites')}
                </span>
              )}
            </span>
          </CollapsibleTrigger>
          <ToolSettingMenu
            value={tool.setting}
            subject={title}
            label={(setting) => t('setting.label', { setting, tool: title })}
            onChange={(setting) => onChange([tool.name], setting)}
            data-testid={`tool-setting-${tool.name}`}
          />
        </div>
        <CollapsibleContent className="text-muted-foreground flex flex-col gap-1.5 pb-3.5 pl-9 pt-1 pr-4 text-sm">
          <p className="max-w-prose whitespace-pre-line text-pretty [overflow-wrap:anywhere]">
            {tool.description || t('tools.noDescription')}
          </p>
          {title !== tool.name && <p className="text-meta font-mono [overflow-wrap:anywhere]">{tool.name}</p>}
        </CollapsibleContent>
      </li>
    </Collapsible>
  )
}
