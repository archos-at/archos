// AUTO-GENERATED from the Python sources named below — do not edit; run `uv run python scripts/generate_tool_declarations.py`

/** The step kind (`thinking.stepName.<kind>`) of each tool the agent binds, by the basename the turn records: `declare(ToolDeclaration(...))` beside each tool (`packages/agent/src/agent/common/tool_declaration.py`). */
export const TOOL_STEP_KINDS: Readonly<Record<string, string>> = {
  "annotation_create": "workspace",
  "annotation_delete": "workspace",
  "annotation_reply_create": "workspace",
  "annotation_update": "workspace",
  "bim_model_query": "workspace",
  "call": "workspace",
  "conversation_draft_file": "workspace",
  "cross_project_brief": "workspace",
  "cross_project_projects": "workspace",
  "cross_project_search": "workspace",
  "drawing_measure": "measure",
  "dxf_measure": "measure",
  "edit_file": "draft",
  "highlight": "annotations",
  "ifc_measure": "measure",
  "knowledge_search": "corpus",
  "law_lookup": "ris",
  "list_files": "documents",
  "look": "drawing",
  "ls": "draft",
  "marks": "annotations",
  "organization_memory_create": "workspace",
  "personal_memory_create": "workspace",
  "personal_memory_forget": "workspace",
  "point": "annotations",
  "present_draft": "draft",
  "project_memory_create": "workspace",
  "propose_file_change": "fileProposal",
  "read_file": "draft",
  "read_passage": "reading",
  "room": "annotations",
  "show_view": "view",
  "surface_documents": "documents",
  "task_delegate": "workspace",
  "view_guide": "view",
  "web_search_tool": "webSearch",
  "write_file": "draft"
}

/** The action status keys a tool call is phrased with (`thinking.turnStatus.<key>`): `declare(ToolDeclaration(...))` beside each tool (`packages/agent/src/agent/common/tool_declaration.py`). */
export const TOOL_STATUS_KEYS = [
  "status.action.annotationsRead",
  "status.action.codeRun",
  "status.action.draftEdit",
  "status.action.draftList",
  "status.action.draftPresented",
  "status.action.draftRead",
  "status.action.draftWrite",
  "status.action.fileProposal",
  "status.action.look",
  "status.action.viewShown",
  "status.action.workspaceCall"
] as const
