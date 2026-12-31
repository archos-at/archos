export const TOOL_ERROR_CODES = ['not_found', 'refused', 'invalid', 'exists', 'unreachable', 'timeout', 'internal'] as const
export type ToolErrorCode = (typeof TOOL_ERROR_CODES)[number]

export class ToolError extends Error {
  readonly code: ToolErrorCode

  constructor(code: ToolErrorCode, message: string, cause?: unknown) {
    super(message, { cause })
    this.name = 'ToolError'
    this.code = code
  }
}

export const isToolErrorCode = (code: unknown): code is ToolErrorCode => TOOL_ERROR_CODES.includes(code as ToolErrorCode)
