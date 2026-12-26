import type { AppRoute } from '@/lib/navigation/app-routes'
import type { OperationName } from '@/lib/agent-api/catalog'
import type { ProductEvent } from './feature'

type Reasons<Name extends string> = Readonly<Partial<Record<Name, string>>>

export const NOT_A_USE = {
  user_signed_in: 'being active is the baseline every feature is read against',
  document_ingest_started: 'the system reading a file after an upload',
  document_ingest_finished: 'the system reading a file after an upload',
  llm_usage_hourly: 'cost ledger',
  llm_usage_by_outcome: 'cost ledger',
  organization_budget_snapshot: 'cost ledger',
  budget_threshold_crossed: 'the system crossing a limit',
  budget_blocked: 'the system refusing a turn over budget',
  push_notification_sent: 'the system sending',
  annotation_due_reminders_sent: 'the system sending',
  job_run_started: 'the system starting a scheduled run; its finish is counted',
  document_revision_likely: 'the system guessing a predecessor; the link a person makes is counted',
  ifc_viewer_frame_pace: 'the viewer measuring how smoothly it draws',
  passage_located: 'the viewer reporting where a cited passage landed; the opening is counted as citation_opened',
  inbound_mail_refused: 'delivery failure',
  inbound_mail_dropped: 'delivery failure',
  inbound_mail_expired: 'delivery housekeeping',
  inbound_mail_receive_failed: 'delivery failure',
  inbound_mail_suggested: 'the system proposing a folder; the decision is counted',
  inbound_mail_sender_filed: 'the system filing by a sender rule',
  answer_failed: 'failure',
  document_preview_failed: 'failure',
  document_page_painted: 'the system drawing a page; how fast, not a use',
  ifc_model_load_failed: 'failure',
  ifc_model_load_stopped: 'failure',
  feature_offer_shown: 'exposure, not action',
  feature_offer_taken: 'a way to a feature; what the person then does there is counted',
  usage_notice_shown: 'exposure, not action',
  norm_dialog_shown: 'exposure, not action; its settling is counted',
  document_uploaded: "source web_batch is the browser's copy of the server's upload event",
  agent_operation_called: "every door but mcp and a2a is the in-product agent's own plumbing",
  answer_finished: 'door event or none is a turn nobody asked for (wakes, schedules)',
  answer_feedback_note_added: 'the note on a vote already counted as answer_feedback_submitted',
  cad_installer_offered: 'exposure, not action; the download is counted',
  cad_install_finished: 'the installer reporting its run, often one IT started; the download is counted',
  cad_installer_finished: 'the installer reporting its run itself, anonymous and often one IT started; the download is counted',
  cad_computer_online: 'a connector coming back by itself; the connecting is counted',
  cad_connection_ended: "a connection ending, mostly by the system; the person's sign-out click is counted",
  cad_call_finished: 'the connector answering a call; the agent tool that asked is counted',
  cad_change_previewed: "the agent proposing a change; the person's decision is counted",
  cad_change_applied: 'the program carrying out an approved change; the approval is counted',
  cad_change_read_back: 'the program confirming a change; the approval is counted',
  cad_change_refused: 'failure',
  cad_palette_signed_out: 'the palette waiting for a sign-in; the sign-in click is counted',
  cad_palette_offline: 'failure',
  cad_palette_problem: 'failure',
  cad_update_staged: 'a computer fetching a newer connector by itself',
  cad_update_started: 'a computer starting the connector it fetched',
  cad_update_installed: 'a computer installing a newer version by itself',
  cad_update_failed: 'a computer telling an update failed',
  cad_update_rolled_back: 'a computer going back to its installed connector',
  cad_update_withdrawn: 'a computer leaving a version the platform took back',
} as const satisfies Reasons<ProductEvent>

export const NOT_A_VISIT = {
  '/app': 'a redirect',
  '/app/platform': 'the operator console',
  '/app/platform/agents': 'the operator console',
  '/app/platform/cards': 'the operator console',
  '/app/platform/feedback': 'the operator console',
  '/app/platform/lessons': 'the operator console',
  '/app/platform/maintenance': 'the operator console',
  '/app/platform/models': 'the operator console',
  '/app/platform/countries': 'the operator console',
  '/app/platform/countries/[countryId]': 'the operator console',
  '/app/platform/countries/[countryId]/map': 'the operator console',
  '/app/platform/organizations/[id]': 'the operator console',
  '/app/platform/quality': 'the operator console',
  '/app/platform/retrieval': 'the operator console',
  '/app/platform/skills': 'the operator console',
  '/app/platform/skills/[skillId]': 'the operator console',
  '/app/platform/storage': 'the operator console',
} as const satisfies Reasons<AppRoute>

export const TOOLS_OF_NO_FEATURE = {
  workspace__describe: "read an operation's input before the door ran it; retired, search_operations shows the input now",
  call_operation: "the agent's door to every workspace operation; the operation is in its input",
  workspace__call: "call_operation's name before 2026-12-15",
  search_operations: "finds an operation for call_operation; it reads the catalog, not the office's documents",
  workspace__search: "search_operations's name before 2026-12-15",
  execute: 'code the agent runs for any feature; what it serves is in its input',
} as const satisfies Reasons<string>

/** Beside the operator console's, which all start with `platform-`. */
export const OPERATIONS_OF_NO_FEATURE = {
  'widget-token-get': 'the token a page needs to load the map widget',
} as const satisfies Reasons<OperationName>
