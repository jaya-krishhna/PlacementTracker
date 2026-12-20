// Application business logic. No Express, no req/res.
import { env } from '../../config/env.js';
import { AppError } from '../../common/errors/AppError.js';
import { applicationRepository } from './application.repository.js';
import { emailEventRepository } from '../emails/emailEvent.repository.js';
import { companyKey, roleKey } from './processors/normalise.js';
import { inferEmploymentType } from './processors/employmentType.js';
import { parseDateInput } from './processors/dates.js';
import { terminalOverrides } from './processors/statusRules.js';
import { toApplicationResponse } from './processors/toResponse.js';

const notFound = () => AppError.notFound('APPLICATION_NOT_FOUND', 'Application not found');

function toDate(input, field) {
  try {
    return parseDateInput(input, env.DEFAULT_TIMEZONE);
  } catch {
    throw AppError.badRequest('VALIDATION_ERROR', 'Invalid request', [
      { path: `body.${field}`, message: 'Invalid date' },
    ]);
  }
}

async function create(userId, input) {
  const applied = toDate(input.appliedDate, 'appliedDate');
  const next = toDate(input.nextAt ?? null, 'nextAt');

  const data = {
    ...input,
    companyKey: companyKey(input.companyName),
    roleKey: roleKey(input.role),
    employmentType: input.employmentType ?? inferEmploymentType(input.role),
    appliedDate: applied.date,
    nextAt: next ? next.date : null,
    nextAtHasTime: next ? next.hasTime : false,
    source: 'manual',
    ...terminalOverrides(input.status),
  };

  const created = await applicationRepository.create(userId, data);
  return toApplicationResponse(created);
}

async function get(userId, id) {
  const app = await applicationRepository.findById(userId, id);
  if (!app) throw notFound();
  return toApplicationResponse(app);
}

async function list(userId, query) {
  const { page, limit } = query;
  const { items, total } = await applicationRepository.list(userId, query);
  return {
    items: items.map(toApplicationResponse),
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit),
  };
}

async function update(userId, id, patch) {
  const existing = await applicationRepository.findById(userId, id);
  if (!existing) throw notFound();

  const set = { ...patch };

  if ('companyName' in patch) set.companyKey = companyKey(patch.companyName);
  if ('role' in patch) set.roleKey = roleKey(patch.role);
  if ('appliedDate' in patch) set.appliedDate = toDate(patch.appliedDate, 'appliedDate').date;
  if ('nextAt' in patch) {
    const next = toDate(patch.nextAt, 'nextAt');
    set.nextAt = next ? next.date : null;
    set.nextAtHasTime = next ? next.hasTime : false;
  }

  Object.assign(set, terminalOverrides(patch.status ?? existing.status));

  const updated = await applicationRepository.update(userId, id, set);
  if (!updated) throw notFound(); // deleted between read and write
  return toApplicationResponse(updated);
}

async function remove(userId, id) {
  const deleted = await applicationRepository.remove(userId, id);
  if (!deleted) throw notFound();
  // Data rule: MongoDB has no cascades, so unlink this user's emails here.
  await emailEventRepository.unlinkApplication(userId, id);
}

export const applicationService = { create, get, list, update, remove };