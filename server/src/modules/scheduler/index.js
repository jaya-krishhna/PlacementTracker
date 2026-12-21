// Wires the scheduler to the real services (kept separate so the scheduler
// logic itself can be tested with fakes).
import { createScheduler } from './scheduler.service.js';
import { connectedAccountRepository } from '../gmail/connectedAccount.repository.js';
import { syncService } from '../emails/sync.service.js';
import { processingService } from '../emails/processing.service.js';
import { applyService } from '../emails/apply.service.js';

export const scheduler = createScheduler({
  listUserIds: () => connectedAccountRepository.findSchedulableUserIds(),
  sync: (userId) => syncService.syncUser(userId),
  process: (userId) => processingService.processQueued(userId),
  apply: (userId) => applyService.applyExtracted(userId),
});