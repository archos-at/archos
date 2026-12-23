import type { ConnectorTool, ToolGroup, ToolSetting, ToolSettings } from './vocabulary'

export interface LabelledTool {
  readonly annotations?: { readonly readOnlyHint?: boolean; readonly destructiveHint?: boolean }
  readonly _meta?: Readonly<Record<string, unknown>>
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function opensItsOwnScreen(meta: LabelledTool['_meta']): boolean {
  const ui = meta?.ui
  return (isRecord(ui) && typeof ui.resourceUri === 'string') || typeof meta?.['ui/resourceUri'] === 'string'
}

export function labelsOf(tool: LabelledTool): Pick<ConnectorTool, 'group' | 'changes' | 'overwrites'> {
  const changes = tool.annotations?.readOnlyHint !== true
  const group: ToolGroup = opensItsOwnScreen(tool._meta) ? 'interactive' : changes ? 'write' : 'read'
  return { group, changes, overwrites: changes && tool.annotations?.destructiveHint === true }
}

export function startSetting(tool: Pick<ConnectorTool, 'changes'>): ToolSetting {
  return tool.changes ? 'approval' : 'allow'
}

export function settingOf(settings: ToolSettings, tool: Pick<ConnectorTool, 'name' | 'changes'>): ToolSetting {
  return Object.hasOwn(settings, tool.name) ? settings[tool.name] : startSetting(tool)
}

export type Verdict = 'runs' | 'asks' | 'hidden'

/** Whatever a call carries leaves the office, so a chat that read restricted content asks before a reading tool too. */
export function verdictOf(setting: ToolSetting, chatReadRestricted: boolean): Verdict {
  if (setting === 'blocked') return 'hidden'
  return setting === 'allow' && !chatReadRestricted ? 'runs' : 'asks'
}

const reachesFurther = (before: ConnectorTool, now: ConnectorTool): boolean =>
  (now.changes && !before.changes) || (now.overwrites && !before.overwrites)

/** A label the server changed or a tool gone for a while never loosens a setting. */
export function settingsAfterRefresh(
  settings: ToolSettings,
  before: readonly ConnectorTool[],
  now: readonly ConnectorTool[],
): ToolSettings {
  const earlier = new Map(before.map((tool) => [tool.name, tool]))
  const present = new Map(now.map((tool) => [tool.name, tool]))
  const chosen = Object.entries(settings).filter(([name, setting]) => {
    if (setting !== 'allow') return true
    const tool = present.get(name)
    const was = earlier.get(name)
    return tool !== undefined && !(was && reachesFurther(was, tool))
  })
  const askedSoFar = now
    .filter((tool) => !tool.changes && earlier.get(tool.name)?.changes && !Object.hasOwn(settings, tool.name))
    .map((tool): [string, ToolSetting] => [tool.name, 'approval'])
  return Object.fromEntries([...chosen, ...askedSoFar])
}
