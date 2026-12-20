// Dashboard read model. Orchestrates the application repository; no Express.
import { env } from '../../config/env.js';
import { APPLICATION_STATUSES } from '../../common/enums.js';
import { applicationRepository } from '../applications/application.repository.js';
import { startOfDayInZone } from '../applications/processors/dates.js';

export const UPCOMING_WINDOW_DAYS = 14;
const UPCOMING_LIMIT = 50;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Upcoming window: from the start of today in DEFAULT_TIMEZONE (so a date-only
 * deadline for today, stored as midnight, still shows) to now + 14 days.
 * Terminal applications are excluded.
 */
async function getSummary(userId, now = new Date()) {
  const from = startOfDayInZone(now, env.DEFAULT_TIMEZONE);
  const to = new Date(now.getTime() + UPCOMING_WINDOW_DAYS * DAY_MS);

  const [statusRows, actionRequired, upcoming] = await Promise.all([
    applicationRepository.countByStatus(userId),
    applicationRepository.countActionRequired(userId),
    applicationRepository.findUpcoming(userId, from, to, UPCOMING_LIMIT),
  ]);

  const byStatus = Object.fromEntries(APPLICATION_STATUSES.map((s) => [s, 0]));
  for (const { status, count } of statusRows) {
    if (status in byStatus) byStatus[status] = count;
  }
  const total = Object.values(byStatus).reduce((a, b) => a + b, 0);

  return {
    total,
    byStatus,
    actionRequired,
    upcomingWindowDays: UPCOMING_WINDOW_DAYS,
    upcomingDeadlines: upcoming.map((a) => ({
      id: a.id,
      companyName: a.companyName,
      role: a.role ?? null,
      status: a.status,
      stageDetail: a.stageDetail ?? null,
      nextAt: a.nextAt.toISOString(),
      nextAtHasTime: Boolean(a.nextAtHasTime),
      nextType: a.nextType ?? null,
      actionRequired: Boolean(a.actionRequired),
    })),
  };
}

export const dashboardService = { getSummary };