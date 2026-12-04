// AUTO-GENERATED from the Python sources named below — do not edit; run `uv run python scripts/generate_tool_declarations.py`

/** The step kind (`thinking.stepName.<kind>`) of each tool the agent binds, by the basename the turn records: `declare(ToolDeclaration(...))` beside each tool (`packages/agent/src/agent/common/tool_declaration.py`). */
export const TOOL_STEP_KINDS: Readonly<Record<string, string>> = {
  "call": "workspace",
  "create_task": "task",
  "drawing_measure": "measure",
  "dxf_measure": "measure",
  "edit_file": "draft",
  "file_draft": "filing",
  "highlight": "annotations",
  "ifc_measure": "measure",
  "ifc_query": "model",
  "knowledge_search": "corpus",
  "law_lookup": "ris",
  "list_files": "documents",
  "look": "drawing",
  "ls": "draft",
  "mark": "annotations",
  "marks": "annotations",
  "point": "annotations",
  "present_draft": "draft",
  "project_lookup": "otherProjects",
  "propose_file_change": "fileProposal",
  "read_file": "draft",
  "read_passage": "reading",
  "remember": "note",
  "reply": "annotations",
  "room": "annotations",
  "show_view": "view",
  "surface_documents": "documents",
  "view_guide": "view",
  "web_search_tool": "webSearch",
  "write_file": "draft"
}

/** The action status keys a tool call is phrased with (`thinking.turnStatus.<key>`): `declare(ToolDeclaration(...))` beside each tool (`packages/agent/src/agent/common/tool_declaration.py`). */
export const TOOL_STATUS_KEYS = [
  "status.action.annotationsDelete",
  "status.action.annotationsPropose",
  "status.action.annotationsRead",
  "status.action.annotationsReply",
  "status.action.annotationsUpdate",
  "status.action.codeRun",
  "status.action.draftEdit",
  "status.action.draftFiled",
  "status.action.draftList",
  "status.action.draftPresented",
  "status.action.draftRead",
  "status.action.draftWrite",
  "status.action.fileProposal",
  "status.action.look",
  "status.action.remember",
  "status.action.taskCreated",
  "status.action.viewShown",
  "status.action.workspaceCall"
] as const
