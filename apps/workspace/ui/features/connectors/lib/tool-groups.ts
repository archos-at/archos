import { TOOL_GROUPS, type ToolGroup, type ToolSetting } from '@/lib/connectors/vocabulary'
import type { ConnectorToolView, ConnectorView } from '@/lib/connectors/wire'

export type ShownSetting = ToolSetting | 'mixed'

export interface GroupedTools {
  group: ToolGroup
  tools: ConnectorToolView[]
}

export function toolsByGroup(tools: readonly ConnectorToolView[]): GroupedTools[] {
  return TOOL_GROUPS.map((group) => ({ group, tools: tools.filter((tool) => tool.group === group) })).filter(
    (entry) => entry.tools.length > 0,
  )
}

export function sharedSetting(tools: readonly ConnectorToolView[]): ShownSetting {
  const [first, ...rest] = tools
  return first && rest.every((tool) => tool.setting === first.setting) ? first.setting : 'mixed'
}

export function withSettings(connector: ConnectorView, settings: ReadonlyMap<string, ToolSetting>): ConnectorView {
  return {
    ...connector,
    tools: connector.tools.map((tool) => ({ ...tool, setting: settings.get(tool.name) ?? tool.setting })),
  }
}
