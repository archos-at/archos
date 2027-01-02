import 'server-only'

import { type EventOptions, PostHog } from 'posthog-node'

import { configuredAppHost } from '@/lib/app-origin'
import { deployedSha, deploymentName } from '@/lib/boot'

import { scrubServerEvent } from './scrub-server-event'

type ServerProperties = Record<string, unknown>

export type ServerEventProperties = Record<string, string | number | boolean | null | undefined>

export type ServerEvent =
  | 'user_signed_in'
  | 'organization_created'
  | 'invitation_accepted_in_app'
  | 'resource_shared'
  | 'task_assigned'
  | 'mention_released'
  | 'job_run_started'
  | 'job_run_finished'
  | 'task_pinned'
  | 'task_template_saved'
  | 'task_template_edited'
  | 'task_template_deleted'
  | 'task_template_customized'
  | 'task_template_followed'
  | 'document_ingest_started'
  | 'document_ingest_finished'
  | 'document_uploaded'
  | 'document_revision_linked'
  | 'document_revision_likely'
  | 'bim_query_executed'
  | 'cad_installer_downloaded'
  | 'cad_install_finished'
  | 'cad_installer_finished'
  | 'cad_computer_connected'
  | 'cad_computer_online'
  | 'cad_connection_ended'
  | 'cad_project_linked'
  | 'cad_copy_answered'
  | 'cad_call_finished'
  | 'cad_change_previewed'
  | 'cad_change_approved'
  | 'cad_change_applied'
  | 'cad_change_read_back'
  | 'cad_change_taken_back'
  | 'cad_change_refused'
  | 'cad_change_dismissed'
  | 'budget_blocked'
  | 'budget_threshold_crossed'
  | 'office_model_key_problem'
  | 'office_model_key_snapshot'
  | 'office_model_keys_checked'
  | 'model_balance_snapshot'
  | 'push_device_registered'
  | 'push_device_removed'
  | 'push_notification_sent'
  | 'annotation_due_reminders_sent'
  | 'annotation_created'
  | 'project_decision_recorded'
  | 'project_decision_answered'
  | 'project_issue_created'
  | 'project_issue_closed'
  | 'project_issue_replied'
  | 'annotation_closed'
  | 'annotation_reopened'
  | 'annotation_carried'
  | 'annotation_carry_undone'
  | 'annotations_bcf_exported'
  | 'annotations_bcf_imported'
  | 'llm_usage_hourly'
  | 'llm_usage_by_outcome'
  | 'organization_budget_snapshot'
  | 'agent_operation_called'
  // Measuring from drawings (ADR-0183): a person's calibration set or withdrawn, and any proposal decided.
  | 'drawing_calibration_set'
  | 'drawing_calibration_withdrawn'
  | 'plan_drawing_changed'
  | 'document_rooms_read'
  | 'document_room_corrected'
  | 'report_exported'
  | 'proposal_decided'
  | 'agent_operation_missing'
  | 'product_feedback_ticket_opened'
  | 'product_feedback_reply_sent'
  | 'inbound_mail_received'
  | 'inbound_mail_refused'
  | 'inbound_mail_dropped'
  | 'inbound_mail_receive_failed'
  | 'inbound_mail_expired'
  | 'inbound_mail_decided'
  | 'inbound_mail_reported'
  | 'inbound_mail_sender_filed'
  | 'inbound_mail_suggested'
  | 'inbound_mail_address_created'
  | 'inbound_mail_address_rotated'
  | 'inbound_mail_address_forwards_changed'
  | 'mail_thread_followed'
  | 'mail_thread_original_downloaded'
  | 'norm_recognized_at_upload'
  | 'office_norm_cited'
  | 'document_downloaded'
  | 'model_check_run'
  | 'model_check_exported'
  | 'project_status_changed'
  | 'project_setup_completed'
  | 'personal_memory_changed'
  | 'dictation_used'
  | 'document_release_changed'
  // A computer's connector or installer telling how an update went (ADR-0230).
  | 'cad_update_staged'
  | 'cad_update_started'
  | 'cad_update_installed'
  | 'cad_update_failed'
  | 'cad_update_rolled_back'
  | 'cad_update_withdrawn'

let client: PostHog | null = null
let resolved = false

export const posthogServerSettings = (): { host: string; projectToken: string } | null => {
  const host = (process.env.NEXT_PUBLIC_POSTHOG_HOST ?? '').trim().replace(/\/+$/, '')
  const projectToken = (process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN ?? '').trim()
  if (!host || !projectToken) return null
  return { host, projectToken }
}

export const isPosthogServerEnabled = (): boolean => posthogServerSettings() !== null

export const serverSuperProperties = (): {
  release: string
  service: string
  app_host?: string
  deployment?: string
} => {
  const host = configuredAppHost()
  const deployment = deploymentName()
  return {
    release: deployedSha(),
    service: process.env.OTEL_SERVICE_NAME?.trim() || 'grid-ui',
    ...(host ? { app_host: host } : {}),
    ...(deployment ? { deployment } : {}),
  }
}

export const getPosthogServer = (): PostHog | null => {
  if (resolved) return client
  const config = posthogServerSettings()
  if (config) {
    client = new PostHog(config.projectToken, {
      host: config.host,
      disableGeoip: true,
      beforeSend: scrubServerEvent,
      flushAt: 20,
      flushInterval: 5_000,
    })
    void client.register(serverSuperProperties())
  }
  resolved = true
  return client
}

export const ORGANIZATION_GROUP = 'organization'
export const SYSTEM_DISTINCT_ID = 'system'

export const organizationProperties = (organizationId: string): ServerProperties => ({
  organization_id: organizationId,
  $groups: { [ORGANIZATION_GROUP]: organizationId },
})

export interface ServerEventIdentity {
  distinctId: string
  properties: ServerProperties
  options: EventOptions
}

export const serverEventIdentity = (
  distinctId: string | null | undefined,
  organizationId: string | null | undefined,
): ServerEventIdentity => {
  const properties: ServerProperties = organizationId ? organizationProperties(organizationId) : {}
  if (distinctId) return { distinctId, properties, options: {} }
  return {
    distinctId: organizationId ? `${ORGANIZATION_GROUP}:${organizationId}` : SYSTEM_DISTINCT_ID,
    properties,
    options: { process_person_profile: false },
  }
}

export interface ServerCapture {
  event: ServerEvent
  distinctId: string | null
  organizationId?: string | null
  properties?: ServerEventProperties
  timestamp?: Date
  uuid?: string
  /** The id stands for something, not someone: PostHog makes no person of it. */
  personless?: boolean
}

export const captureServer = ({ event, distinctId, organizationId, properties, timestamp, uuid, personless }: ServerCapture): boolean => {
  const posthog = getPosthogServer()
  if (!posthog) return false
  const identity = serverEventIdentity(distinctId, organizationId)
  const props: ServerProperties = { ...properties, ...identity.properties }
  const options: EventOptions = personless ? { ...identity.options, process_person_profile: false } : identity.options
  try {
    posthog.capture({ event, distinctId: identity.distinctId, properties: props, options, ...(timestamp ? { timestamp } : {}), ...(uuid ? { uuid } : {}) })
    return true
  } catch (error) {
    console.debug('[posthog] could not queue event', event, error)
    return false
  }
}

export interface PosthogBatch {
  capture(event: ServerCapture & { timestamp: Date; uuid: string }): void
  flush(): Promise<void>
  close(): Promise<void>
}

const BATCH_QUEUE_LIMIT = 2_000

export const createPosthogBatch = (): PosthogBatch | null => {
  const config = posthogServerSettings()
  if (!config) return null
  const posthog = new PostHog(config.projectToken, {
    host: config.host,
    disableGeoip: true,
    beforeSend: scrubServerEvent,
    flushAt: BATCH_QUEUE_LIMIT,
    flushInterval: 0,
    maxQueueSize: BATCH_QUEUE_LIMIT,
  })
  void posthog.register(serverSuperProperties())
  return {
    capture: ({ event, distinctId, organizationId, properties, timestamp, uuid }) => {
      const identity = serverEventIdentity(distinctId, organizationId)
      posthog.capture({
        event,
        distinctId: identity.distinctId,
        properties: { ...properties, ...identity.properties },
        options: identity.options,
        timestamp,
        uuid,
      })
    },
    flush: () => posthog.flush(),
    close: async () => {
      try {
        await posthog.shutdown()
      } catch (error) {
        console.debug('[posthog] export client shutdown failed', error)
      }
    },
  }
}

export const shutdownPosthogServer = async (): Promise<void> => {
  if (!client) return
  try {
    await client.shutdown()
  } catch (error) {
    console.debug('[posthog] shutdown failed', error)
  }
}

export const resetPosthogServerForTests = (): void => {
  client = null
  resolved = false
}
