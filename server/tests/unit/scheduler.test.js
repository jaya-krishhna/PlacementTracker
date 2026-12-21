import { describe, it, expect, vi } from 'vitest';
import cron from 'node-cron';
import { createScheduler, SCHEDULE } from '../../src/modules/scheduler/scheduler.service.js';
import { AppError } from '../../src/common/errors/AppError.js';

const silent = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
const okProcess = { processed: 1, stoppedReason: null };

function setup(overrides = {}) {
  const calls = [];
  const deps = {
    listUserIds: vi.fn(async () => ['u1', 'u2', 'u3']),
    sync: vi.fn(async (u) => (calls.push(`sync:${u}`), { inserted: 2 })),
    process: vi.fn(async (u) => (calls.push(`process:${u}`), okProcess)),
    apply: vi.fn(async (u) => (calls.push(`apply:${u}`), { applied: 1, needsReview: 0 })),
    logger: silent,
    ...overrides,
  };
  return { scheduler: createScheduler(deps), deps, calls };
}

describe('scheduler', () => {
  it('uses a valid every-10-minutes schedule', () => {
    expect(SCHEDULE).toBe('*/10 * * * *');
    expect(cron.validate(SCHEDULE)).toBe(true);
  });

  it('runs sync -> process -> apply for each user, in order', async () => {
    const { scheduler, calls } = setup();
    const summary = await scheduler.runOnce();
    expect(summary).toMatchObject({ skipped: false, users: 3, total: 3, stoppedEarly: false });
    expect(calls).toEqual([
      'sync:u1', 'process:u1', 'apply:u1',
      'sync:u2', 'process:u2', 'apply:u2',
      'sync:u3', 'process:u3', 'apply:u3',
    ]);
  });

  it('a failed sync does not block processing and applying (queued emails still get processed)', async () => {
    const { scheduler, calls } = setup({
      sync: vi.fn(async (u) => {
        calls.push(`sync:${u}`);
        if (u === 'u2') throw AppError.conflict('SYNC_IN_PROGRESS', 'already running');
        return { inserted: 0 };
      }),
    });
    await scheduler.runOnce();
    expect(calls).toEqual([
      'sync:u1', 'process:u1', 'apply:u1',
      'sync:u2', 'process:u2', 'apply:u2',
      'sync:u3', 'process:u3', 'apply:u3',
    ]);
  });

  it('a failing step is logged with its step name and code; the other users still run', async () => {
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const { scheduler, calls } = setup({
      logger,
      process: vi.fn(async (u) => {
        calls.push(`process:${u}`);
        if (u === 'u2') throw AppError.conflict('GMAIL_NEEDS_RECONNECT', 'reconnect');
        return okProcess;
      }),
    });
    await scheduler.runOnce();
    expect(calls).toContain('apply:u2'); // apply needs no Gmail
    expect(calls).toContain('apply:u3');
    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'u2', step: 'process', code: 'GMAIL_NEEDS_RECONNECT' }),
      expect.any(String),
    );
  });

  it('an unexpected error is logged as an error and the run continues', async () => {
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const { scheduler, calls } = setup({
      logger,
      apply: vi.fn(async (u) => {
        calls.push(`apply:${u}`);
        if (u === 'u1') throw new Error('boom');
        return { applied: 0, needsReview: 0 };
      }),
    });
    await scheduler.runOnce();
    expect(calls).toContain('sync:u3');
    expect(logger.error).toHaveBeenCalledWith(expect.objectContaining({ step: 'apply', code: 'UNEXPECTED' }), expect.any(String));
  });

  it.each(['ai_rate_limited', 'ai_config_error'])('stops the whole run on %s (rest stays queued)', async (reason) => {
    const { scheduler, calls } = setup({
      process: vi.fn(async (u) => (calls.push(`process:${u}`), u === 'u1' ? { processed: 0, stoppedReason: reason } : okProcess)),
    });
    const summary = await scheduler.runOnce();
    expect(summary.stoppedEarly).toBe(true);
    expect(calls).toEqual(['sync:u1', 'process:u1', 'apply:u1']); // already-extracted emails still applied
  });

  it('a Gmail-side stop for one user does not stop the others', async () => {
    const { scheduler, calls } = setup({
      process: vi.fn(async (u) => (calls.push(`process:${u}`), u === 'u1' ? { processed: 0, stoppedReason: 'gmail_unavailable' } : okProcess)),
    });
    const summary = await scheduler.runOnce();
    expect(summary.stoppedEarly).toBe(false);
    expect(calls).toContain('apply:u3');
  });

  it('a slow run is never overlapped by the next one', async () => {
    let release;
    const gate = new Promise((r) => (release = r));
    const { scheduler, deps } = setup({ listUserIds: vi.fn(async () => (await gate, ['u1'])) });
    const first = scheduler.runOnce();
    expect(scheduler.isRunning()).toBe(true);
    expect(await scheduler.runOnce()).toEqual({ skipped: true });
    release();
    await first;
    expect(scheduler.isRunning()).toBe(false);
    expect(deps.sync).toHaveBeenCalledTimes(1);
  });

  it('survives a failure listing users', async () => {
    const { scheduler } = setup({ listUserIds: vi.fn(async () => { throw new Error('db down'); }) });
    expect(await scheduler.runOnce()).toMatchObject({ failed: true });
    expect(scheduler.isRunning()).toBe(false);
  });

  it('logs counts only, never email content', async () => {
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const { scheduler } = setup({ logger });
    await scheduler.runOnce();
    const logged = JSON.stringify([...logger.info.mock.calls, ...logger.warn.mock.calls]);
    expect(logged).not.toMatch(/subject|body|summary"/i);
  });

  it('start() runs once immediately and schedules; stop() cancels', async () => {
    const { scheduler, deps } = setup();
    scheduler.start();
    await vi.waitFor(() => expect(deps.apply).toHaveBeenCalledTimes(3));
    expect(cron.getTasks().size).toBeGreaterThan(0);
    scheduler.stop();
  });
});