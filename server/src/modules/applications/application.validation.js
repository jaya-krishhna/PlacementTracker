// Request schemas (strict) and response schemas for /api/applications.
import { z } from '../../common/openapi/registry.js';
import {
  APPLICATION_STATUSES,
  EMPLOYMENT_TYPES,
  APPLICATION_MODES,
  APPLICATION_SOURCES,
} from '../../common/enums.js';
import { objectId } from '../../common/validation/schemas.js';


/** "2026-03-14" (midnight in DEFAULT_TIMEZONE) or ISO date-time WITH offset. */
const dateInput = z
  .union([z.iso.date(), z.iso.datetime({ offset: true })], {
    error: 'Use YYYY-MM-DD or an ISO 8601 date-time with offset (e.g. 2026-03-14T15:00:00+05:30)',
  })
  .openapi({ example: '2026-03-14' });

const text = (max) => z.string().trim().max(max);
const optionalText = (max) => text(max).min(1).nullable().optional();

const jobLink = z
  .url({ protocol: /^https?$/, error: 'Must be an http(s) URL' })
  .max(2048)
  .nullable()
  .optional();

const editableFields = {
  companyName: text(160).min(1, 'Company name is required').openapi({ example: 'Stripe, Inc.' }),
  role: optionalText(160).openapi({ example: 'Software Engineer Intern' }),
  employmentType: z.enum(EMPLOYMENT_TYPES).optional(),
  location: optionalText(160),
  packageLpa: z.number().min(0).max(10000).nullable().optional().openapi({ example: 12.5 }),
  appliedDate: dateInput,
  mode: z.enum(APPLICATION_MODES).optional(),
  status: z.enum(APPLICATION_STATUSES),
  stageDetail: optionalText(200).openapi({ example: 'Round 2 - Technical' }),
  nextAt: dateInput.nullable().optional(),
  nextType: optionalText(64).openapi({ example: 'interview' }),
  actionRequired: z.boolean().optional(),
  actionNote: optionalText(500),
  jobLink,
  notes: z.string().max(5000).nullable().optional(),
  rejectionRound: optionalText(64),
  rejectionReason: optionalText(500),
};

export const createApplicationBody = z.strictObject(editableFields).openapi('CreateApplicationRequest');

export const updateApplicationBody = z
  .strictObject({
    ...editableFields,
    companyName: editableFields.companyName.optional(),
    appliedDate: editableFields.appliedDate.optional(),
    status: editableFields.status.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Provide at least one field to update' })
  .openapi('UpdateApplicationRequest');

export const applicationIdParams = z.strictObject({ id: objectId });

export const LIST_SORTS = [
  'updatedAt',
  '-updatedAt',
  'appliedDate',
  '-appliedDate',
  'companyName',
  '-companyName',
  'nextAt',
  '-nextAt',
];

export const listApplicationsQuery = z.strictObject({
  q: z.string().trim().min(1).max(100).optional().openapi({ description: 'Matches company or role' }),
  status: z.enum(APPLICATION_STATUSES).optional(),
  sort: z.enum(LIST_SORTS).default('-updatedAt'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

// ---- Responses ----

const isoDateTime = z.string().openapi({ format: 'date-time' });

export const ApplicationSchema = z
  .object({
    id: z.string(),
    companyName: z.string(),
    role: z.string().nullable(),
    employmentType: z.enum(EMPLOYMENT_TYPES),
    location: z.string().nullable(),
    packageLpa: z.number().nullable(),
    appliedDate: isoDateTime,
    mode: z.enum(APPLICATION_MODES),
    status: z.enum(APPLICATION_STATUSES),
    stageDetail: z.string().nullable(),
    nextAt: isoDateTime.nullable(),
    nextAtHasTime: z.boolean(),
    nextType: z.string().nullable(),
    actionRequired: z.boolean(),
    actionNote: z.string().nullable(),
    jobLink: z.string().nullable(),
    notes: z.string().nullable(),
    rejectionRound: z.string().nullable(),
    rejectionReason: z.string().nullable(),
    source: z.enum(APPLICATION_SOURCES),
    lastEmailAt: isoDateTime.nullable(),
    lastEmailSummary: z.string().nullable(),
    lastEmailEventId: z.string().nullable(),
    createdFromEmailEventId: z.string().nullable(),
    createdAt: isoDateTime,
    updatedAt: isoDateTime,
  })
  .openapi('Application');

export const ApplicationResponse = z
  .object({ application: ApplicationSchema })
  .openapi('ApplicationResponse');

export const ApplicationListResponse = z
  .object({
    items: z.array(ApplicationSchema),
    page: z.number().int(),
    limit: z.number().int(),
    total: z.number().int(),
    totalPages: z.number().int(),
  })
  .openapi('ApplicationListResponse');