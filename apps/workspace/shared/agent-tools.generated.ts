// AUTO-GENERATED from the Python sources named below — do not edit; run `uv run python scripts/generate/tool_declarations.py`

/** The step kind (`thinking.stepName.<kind>`) of each tool the agent binds, by the basename the turn records: `declare(ToolDeclaration(...))` beside each tool (`packages/agent/src/agent/common/tool_declaration.py`). */
export const TOOL_STEP_KINDS: Readonly<Record<string, string>> = {
  "annotation_list": "annotations",
  "call_operation": "workspace",
  "edit_file": "draft",
  "list_files": "documents",
  "ls": "draft",
  "presence": "presence",
  "present_draft": "draft",
  "propose_file_change": "fileProposal",
  "read_file": "draft",
  "read_passage": "reading",
  "read_web_page": "webSearch",
  "show_view": "view",
  "surface_documents": "documents",
  "web_search": "webSearch",
  "write_file": "draft"
}

/** The action status keys a tool call is phrased with (`thinking.turnStatus.<key>`): `declare(ToolDeclaration(...))` beside each tool (`packages/agent/src/agent/common/tool_declaration.py`). */
export const TOOL_STATUS_KEYS = [
  "status.action.annotationsRead",
  "status.action.annotationsSet",
  "status.action.codeRun",
  "status.action.draftEdit",
  "status.action.draftFiled",
  "status.action.draftList",
  "status.action.draftPresented",
  "status.action.draftRead",
  "status.action.draftWrite",
  "status.action.fileProposal",
  "status.action.look",
  "status.action.modelQuery",
  "status.action.otherProjects",
  "status.action.viewShown",
  "status.action.workspaceCall"
] as const
