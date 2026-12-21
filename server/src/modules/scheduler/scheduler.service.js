// Scheduler: every 10 minutes (and once at start-up) runs sync -> process ->
// apply for every active Gmail connection with a label. No Express.
//  - A global "run in progress" flag means a slow run never overlaps the next.
//  - The per-user locks in sync/process/apply mean a manual button press and
//    the scheduler never work on the same user at once (the loser is skipped).
//  - If every AI model is rate limited (or the AI key/model is wrong) the
//    whole run stops; the remaining emails stay queued for the next run.
//  - Logs counts and durations only, never email content.
import cron from 'node-cron';
import { AppError } from '../../common/errors/AppError.js';
import { logger as defaultLogger } from '../../common/logger.js';

export const SCHEDULE = '*/10 * * * *'; // every 10 minutes
const AI_STOP_REASONS = new Set(['ai_rate_limited', 'ai_config_error']);

/**
 * Built from its dependencies so it can be tested without a database.
 * @param {{ listUserIds: () => Promise<string[]>, sync: Function, process: Function, apply: Function, logger?: object }} deps
 */
export function createScheduler({ listUserIds, sync, process, apply, logger = defaultLogger }) {
  let running = false;
  let task = null;

  /** Runs one step; a failure is logged and does not stop the next step. */
  async function step(name, userId, fn) {
    try {
      return await fn(userId);
    } catch (err) {
      // Expected problems (needs reconnect, label deleted, already running...) are
      // warnings; anything else is an error. Either way the user's next step still runs.
      const code = err instanceof AppError ? err.code : 'UNEXPECTED';
      const log = err instanceof AppError ? logger.warn.bind(logger) : logger.error.bind(logger);
      log({ userId, step: name, code }, `Scheduled ${name} failed for user`);
      return null;
    }
  }

  /**
   * One pipeline for one user. Steps are independent: a failed sync must not
   * leave already-queued emails unprocessed, and apply needs no Gmail at all.
   * Returns { stopAll } when the AI is unavailable for everyone.
   */
  async function runForUser(userId) {
    const started = Date.now();
    const s = await step('sync', userId, sync);
    const p = await step('process', userId, process);
    const a = await step('apply', userId, apply);
    logger.info(
      {
        userId,
        synced: s?.inserted ?? null,
        processed: p?.processed ?? null,
        stoppedReason: p?.stoppedReason ?? null,
        applied: a?.applied ?? null,
        needsReview: a?.needsReview ?? null,
        durationMs: Date.now() - started,
      },
      'Scheduled pipeline finished for user',
    );
    return { stopAll: AI_STOP_REASONS.has(p?.stoppedReason) };
  }

  /** One full run over all users. Returns a summary (also used by tests). */
  async function runOnce() {
    if (running) {
      logger.info('Scheduled run skipped: previous run still in progress');
      return { skipped: true };
    }
    running = true;
    const started = Date.now();
    let users = 0;
    let stoppedEarly = false;
    try {
      const userIds = await listUserIds();
      for (const userId of userIds) {
        users += 1;
        const { stopAll } = await runForUser(userId);
        if (stopAll) {
          stoppedEarly = true;
          logger.warn('Scheduled run stopped: AI unavailable; remaining emails stay queued');
          break;
        }
      }
      const summary = { skipped: false, users, total: userIds.length, stoppedEarly, durationMs: Date.now() - started };
      logger.info(summary, 'Scheduled run finished');
      return summary;
    } catch (err) {
      logger.error({ code: err?.code ?? 'UNEXPECTED' }, 'Scheduled run failed');
      return { skipped: false, failed: true, users, durationMs: Date.now() - started };
    } finally {
      running = false;
    }
  }

  function start() {
    if (task) return;
    task = cron.schedule(SCHEDULE, () => void runOnce(), { name: 'gmail-pipeline' });
    void runOnce(); // once at start-up
    logger.info({ schedule: SCHEDULE }, 'Scheduler started');
  }

  function stop() {
    task?.stop();
    task?.destroy?.();
    task = null;
  }

  return { start, stop, runOnce, isRunning: () => running };
}