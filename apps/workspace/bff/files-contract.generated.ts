// AUTO-GENERATED from `apps/files/openapi.json`, which the file service's routes describe — do not edit; run `task files:contract`

import { z } from 'zod'

export const filesAgentAuthorshipSchema = z.object({"approved_at": z.string().nullable().optional(), "approved_by": z.string().nullable().optional(), "producer": z.string().nullable().optional()})
export type FilesAgentAuthorship = z.infer<typeof filesAgentAuthorshipSchema>

export const filesFileIdSchema = z.string()
export type FilesFileId = z.infer<typeof filesFileIdSchema>

export const filesCountrySchema = z.string()
export type FilesCountry = z.infer<typeof filesCountrySchema>

export const filesLicenceSchema = z.enum(["public_open", "public_restricted", "licensed"])
export type FilesLicence = z.infer<typeof filesLicenceSchema>

export const filesProjectFactsSchema = z.object({"building_class": z.array(z.number().int()).optional(), "construction_method": z.array(z.string()).optional(), "federal_state": z.string().nullable().optional(), "uses": z.array(z.string()).optional(), "work_type": z.array(z.string()).optional()})
export type FilesProjectFacts = z.infer<typeof filesProjectFactsSchema>

export const filesProjectStatusSchema = z.enum(["active", "paused", "closed"])
export type FilesProjectStatus = z.infer<typeof filesProjectStatusSchema>

export const filesProjectSchema = z.object({"facts": filesProjectFactsSchema.optional(), "status": filesProjectStatusSchema})
export type FilesProject = z.infer<typeof filesProjectSchema>

export const filesFactsSchema = z.object({"ai_processing_attested": z.boolean().nullable().optional(), "country": filesCountrySchema.nullable().optional(), "doc_class": z.string().nullable().optional(), "edition": z.string().nullable().optional(), "filed_mail": z.boolean().optional(), "licence": filesLicenceSchema.nullable().optional(), "project": filesProjectSchema.nullable().optional(), "quote_limit": z.number().int().nullable().optional(), "released": z.boolean().nullable().optional(), "superseded": z.boolean().optional(), "tags": z.array(z.string()).nullable().optional(), "topics": z.array(z.string()).nullable().optional(), "type_tag": z.string().nullable().optional(), "written_by_agent": filesAgentAuthorshipSchema.nullable().optional()})
export type FilesFacts = z.infer<typeof filesFactsSchema>

export const filesPrioritySchema = z.enum(["normal", "bulk"])
export type FilesPriority = z.infer<typeof filesPrioritySchema>

export const filesScreeningToldSchema = z.union([z.object({"check": z.literal("off")}), z.object({"check": z.literal("released")}), z.object({"check": z.literal("policy")})])
export type FilesScreeningTold = z.infer<typeof filesScreeningToldSchema>

export const filesReadingToldSchema = z.object({"facts": filesFactsSchema, "priority": filesPrioritySchema, "screening": filesScreeningToldSchema})
export type FilesReadingTold = z.infer<typeof filesReadingToldSchema>

export const filesWantedSchema = z.enum(["searchable", "kept"])
export type FilesWanted = z.infer<typeof filesWantedSchema>

export const filesDeclaredToldSchema = z.object({"file": filesFileIdSchema, "folder": z.string(), "name": z.string(), "reading": filesReadingToldSchema, "round": z.number().int(), "scope": z.string(), "wanted": filesWantedSchema})
export type FilesDeclaredTold = z.infer<typeof filesDeclaredToldSchema>

export const filesDocumentIdSchema = z.string()
export type FilesDocumentId = z.infer<typeof filesDocumentIdSchema>

export const filesProgressSchema = z.object({"drawings": z.number().int(), "drawings_read": z.number().int(), "summary_pending": z.boolean()})
export type FilesProgress = z.infer<typeof filesProgressSchema>

export const filesFailureSchema = z.enum(["encrypted", "unreadable", "unsupported", "bytes_missing", "refused", "crashed", "gave_up"])
export type FilesFailure = z.infer<typeof filesFailureSchema>

export const filesCoverageSchema = z.object({"drawings": z.number().int(), "drawings_read": z.number().int(), "not_read": z.number().int(), "pages": z.number().int(), "render_cap": z.number().int(), "text": z.number().int(), "transcribed": z.number().int(), "transcription_cap": z.number().int(), "transcription_failed": z.number().int(), "unreadable": z.number().int(), "vision_failed": z.number().int()})
export type FilesCoverage = z.infer<typeof filesCoverageSchema>

export const filesNoticeKindSchema = z.enum(["approval", "information_request", "refusal", "other"])
export type FilesNoticeKind = z.infer<typeof filesNoticeKindSchema>

export const filesRequirementKindSchema = z.enum(["condition", "information_request", "note"])
export type FilesRequirementKind = z.infer<typeof filesRequirementKindSchema>

export const filesRequirementSchema = z.object({"content": z.string(), "evidence": z.string().nullable().optional(), "kind": filesRequirementKindSchema, "legal_basis": z.string().nullable().optional(), "page": z.number().int().nullable().optional()})
export type FilesRequirement = z.infer<typeof filesRequirementSchema>

export const filesPermitRecordSchema = z.object({"authority": z.string().nullable().optional(), "issued_on": z.string().nullable().optional(), "kind": filesNoticeKindSchema, "municipality": z.string().nullable().optional(), "reference": z.string().nullable().optional(), "requirements": z.array(filesRequirementSchema)})
export type FilesPermitRecord = z.infer<typeof filesPermitRecordSchema>

export const filesTitleBlockSchema = z.object({"document_number": z.string().nullable().optional(), "revision": z.string().nullable().optional(), "revision_date": z.string().nullable().optional(), "scale": z.string().nullable().optional(), "title": z.string().nullable().optional()})
export type FilesTitleBlock = z.infer<typeof filesTitleBlockSchema>

export const filesSheetFactsSchema = filesTitleBlockSchema.and(z.object({"page": z.number().int()}))
export type FilesSheetFacts = z.infer<typeof filesSheetFactsSchema>

export const filesCountedSchema = z.object({"dates": z.number().int(), "facts": z.number().int(), "parties": z.number().int()})
export type FilesCounted = z.infer<typeof filesCountedSchema>

export const filesDateKindSchema = z.enum(["issued", "plan_date", "received", "valid_until", "meeting", "deadline", "other"])
export type FilesDateKind = z.infer<typeof filesDateKindSchema>

export const filesDatedSchema = z.object({"date": z.string(), "kind": filesDateKindSchema, "quote": z.string()})
export type FilesDated = z.infer<typeof filesDatedSchema>

export const filesDisciplineSchema = z.enum(["Standsicherheit", "Brandschutz", "Hygiene/Gesundheit/Umweltschutz", "Nutzungssicherheit/Barrierefreiheit", "Schallschutz", "Energieeinsparung/W\u00e4rmeschutz"])
export type FilesDiscipline = z.infer<typeof filesDisciplineSchema>

export const filesDocumentClassSchema = z.enum(["oib_guideline", "oib_guide", "oib_explanatory_note", "oib_definitions", "oib_reference", "oib_amendment", "external_standard", "law", "other"])
export type FilesDocumentClass = z.infer<typeof filesDocumentClassSchema>

export const filesDocumentTypeSchema = z.enum(["submission_drawing", "construction_drawing", "site_plan", "zoning_plan", "building_description", "fire_safety_concept", "structural_analysis", "energy_certificate", "building_physics", "soil_report", "expert_report", "permit", "application", "meeting_minutes", "correspondence", "offer", "invoice", "contract", "specification", "schedule", "calculation", "photo", "legal_text", "other"])
export type FilesDocumentType = z.infer<typeof filesDocumentTypeSchema>

export const filesFactKeySchema = z.enum(["building_class", "storeys_above_ground", "storeys_below_ground", "building_height", "gross_floor_area", "usable_floor_area", "plot_area", "floor_area_ratio", "site_coverage_ratio", "units", "parking_spaces", "use", "construction_method", "escape_route_length", "room_height", "energy_class", "heating_demand"])
export type FilesFactKey = z.infer<typeof filesFactKeySchema>

export const filesFactSchema = z.object({"key": filesFactKeySchema, "page": z.number().int(), "quote": z.string(), "unit": z.string().nullable().optional(), "value": z.string()})
export type FilesFact = z.infer<typeof filesFactSchema>

export const filesRoleSchema = z.enum(["client", "architect", "engineer", "authority", "contractor", "author", "other"])
export type FilesRole = z.infer<typeof filesRoleSchema>

export const filesPartySchema = z.object({"name": z.string(), "role": filesRoleSchema})
export type FilesParty = z.infer<typeof filesPartySchema>

export const filesPlaceSchema = z.object({"address": z.string().nullable().optional(), "municipality": z.string().nullable().optional(), "state": z.string().nullable().optional()})
export type FilesPlace = z.infer<typeof filesPlaceSchema>

export const filesTypeTagSchema = z.enum(["Bebauungsplan", "Fl\u00e4chenwidmungsplan", "Grundriss", "Schnitt", "Ansicht", "Detail", "Gutachten", "Bescheid", "Norm/Richtlinie", "Vertrag", "correspondence", "Foto", "Sonstiges"])
export type FilesTypeTag = z.infer<typeof filesTypeTagSchema>

export const filesDocumentFactsSchema = z.object({"dates": z.array(filesDatedSchema), "disciplines": z.array(filesDisciplineSchema), "document_class": filesDocumentClassSchema.nullable().optional(), "document_type": filesDocumentTypeSchema, "facts": z.array(filesFactSchema), "parties": z.array(filesPartySchema), "place": filesPlaceSchema, "summary": z.string(), "tag": filesTypeTagSchema, "title": z.string().nullable().optional(), "topics": z.array(z.string())})
export type FilesDocumentFacts = z.infer<typeof filesDocumentFactsSchema>

export const filesNotInTheFileSchema = z.object({"dates": z.number().int(), "facts": z.number().int(), "facts_found_on_another_page": z.number().int(), "parties": z.number().int(), "place_fields": z.number().int()})
export type FilesNotInTheFile = z.infer<typeof filesNotInTheFileSchema>

export const filesUnderstoodSchema = z.object({"answered": filesCountedSchema, "dropped": filesNotInTheFileSchema, "facts": filesDocumentFactsSchema})
export type FilesUnderstood = z.infer<typeof filesUnderstoodSchema>

export const filesLearnedSchema = z.object({"coverage": filesCoverageSchema, "document": filesUnderstoodSchema.nullable().optional(), "permit": filesPermitRecordSchema.nullable().optional(), "sheet": filesSheetFactsSchema.nullable().optional()})
export type FilesLearned = z.infer<typeof filesLearnedSchema>

export const filesScreenedSchema = z.enum(["clean", "partial", "unchecked", "released"])
export type FilesScreened = z.infer<typeof filesScreenedSchema>

export const filesCheckedSchema = z.enum(["full", "partial"])
export type FilesChecked = z.infer<typeof filesCheckedSchema>

export const filesFoundSchema = z.enum(["term", "iban", "at_svnr", "credit_card", "de_svnr", "de_tax_id"])
export type FilesFound = z.infer<typeof filesFoundSchema>

export const filesReasonSchema = z.object({"count": z.number().int(), "kind": filesFoundSchema, "pages": z.array(z.number().int()), "pages_truncated": z.boolean(), "sample": z.string().nullable().optional(), "term": z.string().nullable().optional()})
export type FilesReason = z.infer<typeof filesReasonSchema>

export const filesVerdictSchema = z.object({"after_transcription": z.boolean(), "checked": filesCheckedSchema, "omitted": z.number().int(), "reasons": z.array(filesReasonSchema), "sha256": z.string()})
export type FilesVerdict = z.infer<typeof filesVerdictSchema>

export const filesWaitingSchema = z.enum(["store_unreachable", "index_unreachable", "provider_busy", "provider_refused_payment", "converter_unreachable", "database_unreachable", "key_unreachable", "allowance_spent"])
export type FilesWaiting = z.infer<typeof filesWaitingSchema>

export const filesStateSchema = z.union([z.object({"state": z.literal("queued")}), z.object({"state": z.literal("reading")}), z.object({"learned": filesLearnedSchema.nullable().optional(), "pages": z.number().int(), "passages": z.number().int(), "screened": filesScreenedSchema, "state": z.literal("searchable")}), z.object({"state": z.literal("kept")}), z.object({"state": z.literal("held"), "verdict": filesVerdictSchema}), z.object({"reason": filesWaitingSchema, "retry_at": z.string(), "state": z.literal("waiting")}), z.object({"read_again": z.boolean(), "reason": filesFailureSchema, "state": z.literal("failed")}), z.object({"state": z.literal("forgotten")})])
export type FilesState = z.infer<typeof filesStateSchema>

export const filesDocumentSchema = filesDeclaredToldSchema.and(filesStateSchema).and(z.object({"changed": z.string(), "id": filesDocumentIdSchema, "progress": filesProgressSchema.nullable().optional(), "revision": z.number().int(), "searchable_passages": z.number().int()}))
export type FilesDocument = z.infer<typeof filesDocumentSchema>

export const filesChangedSchema = z.object({"documents": z.array(filesDocumentSchema)})
export type FilesChanged = z.infer<typeof filesChangedSchema>

export const filesDetectorSchema = z.enum(["iban", "at_svnr", "credit_card", "de_svnr", "de_tax_id"])
export type FilesDetector = z.infer<typeof filesDetectorSchema>

export const filesPolicySchema = z.object({"content_terms": z.array(z.string()), "detectors": z.array(filesDetectorSchema)})
export type FilesPolicy = z.infer<typeof filesPolicySchema>

export const filesScreeningSchema = z.union([z.object({"check": z.literal("off")}), z.object({"check": z.literal("released"), "sha256": z.string()}), filesPolicySchema.and(z.object({"check": z.literal("policy")}))])
export type FilesScreening = z.infer<typeof filesScreeningSchema>

export const filesReadingSchema = z.object({"facts": filesFactsSchema.optional(), "priority": filesPrioritySchema.optional(), "screening": filesScreeningSchema})
export type FilesReading = z.infer<typeof filesReadingSchema>

export const filesDeclaredSchema = z.object({"file": filesFileIdSchema, "folder": z.string().optional(), "name": z.string(), "reading": filesReadingSchema, "round": z.number().int().optional(), "scope": z.string(), "wanted": filesWantedSchema})
export type FilesDeclared = z.infer<typeof filesDeclaredSchema>

export const filesDeclaredAsSchema = filesDeclaredSchema.and(z.object({"id": filesDocumentIdSchema}))
export type FilesDeclaredAs = z.infer<typeof filesDeclaredAsSchema>

export const filesDeclaredManySchema = z.object({"documents": z.array(filesDeclaredAsSchema)})
export type FilesDeclaredMany = z.infer<typeof filesDeclaredManySchema>

export const filesFrameSchema = z.object({"bottom": z.number(), "left": z.number(), "right": z.number(), "top": z.number()})
export type FilesFrame = z.infer<typeof filesFrameSchema>

export const filesReadFromSchema = z.enum(["text", "visual", "inferred"])
export type FilesReadFrom = z.infer<typeof filesReadFromSchema>

export const filesQuantitySchema = z.object({"object": z.string(), "property": z.string(), "read_from": filesReadFromSchema, "unit": z.string().nullable().optional(), "value": z.string()})
export type FilesQuantity = z.infer<typeof filesQuantitySchema>

export const filesRegionKindSchema = z.enum(["floor_plan", "section", "elevation", "detail", "site_plan", "perspective", "axonometric", "photo", "diagram", "table", "legend", "map", "other"])
export type FilesRegionKind = z.infer<typeof filesRegionKindSchema>

export const filesRegionSchema = z.object({"annotations": z.array(z.string()), "box": filesFrameSchema, "kind": filesRegionKindSchema, "quantities": z.array(filesQuantitySchema), "scale": z.string().nullable().optional(), "title": z.string().nullable().optional()})
export type FilesRegion = z.infer<typeof filesRegionSchema>

export const filesDepictionSchema = z.object({"regions": z.array(filesRegionSchema), "title_block": filesTitleBlockSchema.nullable().optional(), "words": z.string()})
export type FilesDepiction = z.infer<typeof filesDepictionSchema>

export const filesFileSchema = z.object({"created": z.string(), "home": z.string(), "id": filesFileIdSchema, "media": z.string(), "pages": z.number().int().nullable().optional(), "sha256": z.string(), "size": z.number().int()})
export type FilesFile = z.infer<typeof filesFileSchema>

export const filesFormSchema = z.enum(["original", "pdf"])
export type FilesForm = z.infer<typeof filesFormSchema>

export const filesHeardSchema = z.object({"refused": z.array(filesDocumentIdSchema).optional()})
export type FilesHeard = z.infer<typeof filesHeardSchema>

export const filesHomeUsageSchema = z.object({"bytes": z.number().int(), "files": z.number().int(), "home": z.string()})
export type FilesHomeUsage = z.infer<typeof filesHomeUsageSchema>

export const filesLinkSchema = z.object({"expires": z.string(), "url": z.string()})
export type FilesLink = z.infer<typeof filesLinkSchema>

export const filesLinkWantedSchema = z.object({"form": filesFormSchema.optional(), "inline": z.boolean().optional(), "name": z.string(), "seconds": z.number().int()})
export type FilesLinkWanted = z.infer<typeof filesLinkWantedSchema>

export const filesNotReadSchema = z.enum(["render_cap", "vision_failed", "transcription_failed", "transcription_cap", "undrawable"])
export type FilesNotRead = z.infer<typeof filesNotReadSchema>

export const filesPackedSchema = z.object({"file": filesFileIdSchema, "path": z.string()})
export type FilesPacked = z.infer<typeof filesPackedSchema>

export const filesPageKindSchema = z.enum(["drawing", "text", "table", "photo", "form"])
export type FilesPageKind = z.infer<typeof filesPageKindSchema>

export const filesPageReadingSchema = z.enum(["none", "transcribe", "describe"])
export type FilesPageReading = z.infer<typeof filesPageReadingSchema>

export const filesSettledBySchema = z.enum(["rule", "model"])
export type FilesSettledBy = z.infer<typeof filesSettledBySchema>

export const filesStoreySchema = z.enum(["basement", "lower_ground", "ground", "upper_1", "upper_2", "upper_3", "upper_4", "upper_5", "attic"])
export type FilesStorey = z.infer<typeof filesStoreySchema>

export const filesViewSchema = z.enum(["floor_plan", "section", "elevation", "site_plan", "detail"])
export type FilesView = z.infer<typeof filesViewSchema>

export const filesPageLookSchema = z.object({"kind": filesPageKindSchema.nullable().optional(), "needs_looking": z.number(), "reading": filesPageReadingSchema, "settled_by": filesSettledBySchema, "storey": filesStoreySchema.nullable().optional(), "view": filesViewSchema.nullable().optional()})
export type FilesPageLook = z.infer<typeof filesPageLookSchema>

export const filesPageReadSchema = z.object({"depiction": filesDepictionSchema.nullable().optional(), "look": filesPageLookSchema.nullable().optional(), "not_read": filesNotReadSchema.nullable().optional(), "page": z.number().int(), "title_block": filesTitleBlockSchema, "title_block_frame": filesFrameSchema.nullable().optional(), "transcript": z.string().nullable().optional()})
export type FilesPageRead = z.infer<typeof filesPageReadSchema>

export const filesPageTextSchema = z.object({"height": z.number(), "number": z.number().int(), "read": filesPageReadSchema.nullable().optional(), "text": z.string(), "width": z.number()})
export type FilesPageText = z.infer<typeof filesPageTextSchema>

export const filesPageWordSchema = z.object({"size": z.number(), "text": z.string(), "turn": z.number().int(), "x": z.number(), "y": z.number()})
export type FilesPageWord = z.infer<typeof filesPageWordSchema>

export const filesPageWordsSchema = z.object({"height": z.number(), "printed": z.number().int(), "unit": z.number(), "widened": z.boolean(), "width": z.number(), "words": z.array(filesPageWordSchema)})
export type FilesPageWords = z.infer<typeof filesPageWordsSchema>

export const filesPagesSchema = z.object({"count": z.number().int().nullable().optional(), "pages": z.array(filesPageTextSchema)})
export type FilesPages = z.infer<typeof filesPagesSchema>

export const filesRefusalCodeSchema = z.enum(["not_allowed", "bad_request", "no_such_file", "no_such_document", "no_such_form", "already_stored", "id_in_use", "over_limit", "too_large", "upload_broke_off", "unavailable", "internal"])
export type FilesRefusalCode = z.infer<typeof filesRefusalCodeSchema>

export const filesRefusedSchema = z.object({"error": filesRefusalCodeSchema, "file": filesFileSchema.nullable().optional(), "limit": z.number().int().nullable().optional(), "message": z.string(), "used": z.number().int().nullable().optional()})
export type FilesRefused = z.infer<typeof filesRefusedSchema>

export const filesStatesWantedSchema = z.object({"documents": z.array(filesDocumentIdSchema)})
export type FilesStatesWanted = z.infer<typeof filesStatesWantedSchema>

export const filesUsageSchema = z.object({"bytes": z.number().int(), "homes": z.array(filesHomeUsageSchema)})
export type FilesUsage = z.infer<typeof filesUsageSchema>

export const filesZipWantedSchema = z.object({"directories": z.array(z.string()).optional(), "entries": z.array(filesPackedSchema)})
export type FilesZipWanted = z.infer<typeof filesZipWantedSchema>

export const FILES_ROUTES = {
  "bytes": {
    "method": "GET",
    "path": "/v1/files/{id}/bytes"
  },
  "declare": {
    "method": "PUT",
    "path": "/v1/documents/{id}"
  },
  "declare_many": {
    "method": "PUT",
    "path": "/v1/documents"
  },
  "document": {
    "method": "GET",
    "path": "/v1/documents/{id}"
  },
  "file": {
    "method": "GET",
    "path": "/v1/files/{id}"
  },
  "forget_document": {
    "method": "DELETE",
    "path": "/v1/documents/{id}"
  },
  "forget_file": {
    "method": "DELETE",
    "path": "/v1/files/{id}"
  },
  "forget_home": {
    "method": "DELETE",
    "path": "/v1/homes/{home}"
  },
  "link": {
    "method": "POST",
    "path": "/v1/files/{id}/link"
  },
  "page": {
    "method": "GET",
    "path": "/v1/files/{id}/pages/{number}"
  },
  "page_words": {
    "method": "GET",
    "path": "/v1/files/{id}/pages/{number}/words"
  },
  "pages": {
    "method": "GET",
    "path": "/v1/files/{id}/pages"
  },
  "pdf": {
    "method": "POST",
    "path": "/v1/pdf"
  },
  "picture": {
    "method": "GET",
    "path": "/v1/files/{id}/pages/{number}/picture"
  },
  "states": {
    "method": "POST",
    "path": "/v1/documents/states"
  },
  "thumbnail": {
    "method": "GET",
    "path": "/v1/files/{id}/thumbnail"
  },
  "upload": {
    "method": "PUT",
    "path": "/v1/files/{id}"
  },
  "usage": {
    "method": "GET",
    "path": "/v1/usage"
  },
  "zip": {
    "method": "POST",
    "path": "/v1/zip"
  }
} as const
