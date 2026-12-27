export const CONNECTOR_SIGN_INS = ['automatic', 'key'] as const
export type ConnectorSignIn = (typeof CONNECTOR_SIGN_INS)[number]

export const CONNECTOR_ACCOUNT_STATUSES = ['signed_in', 'signed_out', 'expired'] as const
export type ConnectorAccountStatus = (typeof CONNECTOR_ACCOUNT_STATUSES)[number]

export const TOOL_GROUPS = ['interactive', 'read', 'write'] as const
export type ToolGroup = (typeof TOOL_GROUPS)[number]

export const CONNECTOR_TOOL_SETTINGS = ['allow', 'approval', 'ask', 'blocked'] as const
export type ToolSetting = (typeof CONNECTOR_TOOL_SETTINGS)[number]

export type ToolSettings = Record<string, ToolSetting>

export interface ConnectorTool {
  name: string
  title: string | null
  description: string
  inputSchema: Record<string, unknown>
  group: ToolGroup
  changes: boolean
  overwrites: boolean
}
