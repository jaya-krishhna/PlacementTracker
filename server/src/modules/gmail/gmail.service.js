// Gmail connection business logic. No Express, no req/res, no googleapis.
import { env } from '../../config/env.js';
import { AppError } from '../../common/errors/AppError.js';
import { logger } from '../../common/logger.js';
import { gmailClient, GMAIL_READONLY_SCOPE } from './gmail.client.js';
import { GmailError } from './gmail.errors.js';
import { encryptWithKey, decryptWithKey, TokenDecryptionError } from './tokenCrypto.js';
import { createOAuthState, verifyOAuthState } from './oauthState.js';
import { connectedAccountRepository as repo } from './connectedAccount.repository.js';
import { emailEventRepository } from '../emails/emailEvent.repository.js';
import { senderRepository } from '../senders/sender.repository.js';

const encrypt = (token) => encryptWithKey(token, env.TOKEN_ENCRYPTION_KEY);
const decrypt = (payload) => decryptWithKey(payload, env.TOKEN_ENCRYPTION_KEY);

const notConnected = () =>
  AppError.conflict('GMAIL_NOT_CONNECTED', 'Connect your Gmail account first');
const needsReconnect = () =>
  AppError.conflict('GMAIL_NEEDS_RECONNECT', 'Gmail access expired or was revoked. Please reconnect.');

function toStatus(account) {
  if (!account) {
    return { connected: false, googleEmail: null, status: null, labelId: null, labelName: null, lastSyncedAt: null };
  }
  return {
    connected: true,
    googleEmail: account.googleEmail,
    status: account.status,
    labelId: account.labelId ?? null,
    labelName: account.labelName ?? null,
    lastSyncedAt: account.lastSyncedAt ? account.lastSyncedAt.toISOString() : null,
  };
}

/**
 * Loads the account and its decrypted refresh token, or throws a clear 409.
 * Exported so later phases (sync, processing) reuse the same checks.
 */
async function getUsableAccount(userId) {
  const account = await repo.findByUserWithToken(userId);
  if (!account) throw notConnected();
  if (account.status === 'needs_reconnect') throw needsReconnect();
  try {
    return { account, refreshToken: decrypt(account.encryptedRefreshToken) };
  } catch (err) {
    if (!(err instanceof TokenDecryptionError)) throw err;
    // Key changed or data tampered: the token is unusable, so ask to reconnect.
    await repo.update(userId, { status: 'needs_reconnect' });
    logger.warn({ userId }, 'Stored Gmail token could not be decrypted; marked needs_reconnect');
    throw needsReconnect();
  }
}

/**
 * Maps a GmailError to an AppError. invalid_grant also flags the account,
 * so the UI can show "Reconnect". Exported for later phases.
 */
async function handleGmailError(userId, err, { notFound } = {}) {
  if (!(err instanceof GmailError)) throw err;
  switch (err.reason) {
    case 'invalid_grant':
      await repo.update(userId, { status: 'needs_reconnect' });
      logger.warn({ userId }, 'Gmail invalid_grant; marked needs_reconnect');
      throw needsReconnect();
    case 'not_found':
      throw notFound ?? AppError.notFound('GMAIL_NOT_FOUND', 'Not found in Gmail');
    case 'rate_limited':
      throw AppError.tooManyRequests('Gmail rate limit reached. Try again shortly.');
    case 'forbidden':
      throw AppError.forbidden('GMAIL_FORBIDDEN', 'Gmail refused the request. Try reconnecting.');
    case 'unavailable':
      throw new AppError(503, 'GMAIL_UNAVAILABLE', 'Gmail is temporarily unavailable');
    default:
      throw new AppError(502, 'GMAIL_ERROR', 'Unexpected error from Gmail');
  }
}

/** Step 1: returns Google's consent URL plus the nonce the controller puts in a cookie. */
function startConnect(userId) {
  const { state, nonce } = createOAuthState(userId);
  return { url: gmailClient.buildAuthUrl(state), nonce };
}

/**
 * Step 2: Google redirected back. Never throws: returns { ok, reason } so the
 * controller can always redirect the browser to the frontend.
 */
async function completeConnect({ code, state, error, nonce }) {
  if (error) return { ok: false, reason: error === 'access_denied' ? 'access_denied' : 'google_error' };
  const userId = verifyOAuthState(state, nonce);
  if (!userId) return { ok: false, reason: 'invalid_state' };
  if (!code) return { ok: false, reason: 'missing_code' };

  try {
    const { refreshToken, scopes } = await gmailClient.exchangeCode(code);
    if (!scopes.includes(GMAIL_READONLY_SCOPE)) return { ok: false, reason: 'missing_scope' };
    if (!refreshToken) return { ok: false, reason: 'no_refresh_token' };

    const googleEmail = await gmailClient.getProfileEmail(refreshToken);
    const previous = await repo.findByUserWithToken(userId);

    const set = { googleEmail, encryptedRefreshToken: encrypt(refreshToken), status: 'active' };
    const switchedAccount = previous && previous.googleEmail !== googleEmail;
    if (switchedAccount) {
      // Label IDs belong to one mailbox, so a different Google account starts fresh.
      Object.assign(set, { labelId: null, labelName: null, lastSyncedAt: null });
    }
    await repo.upsert(userId, set);

    // Revoke the OLD account's grant only when it was a different Google account.
    // (Revoking for the same account would also kill the token we just stored.)
    if (switchedAccount) await revokeQuietly(userId, previous.encryptedRefreshToken);

    logger.info({ userId }, 'Gmail connected');
    return { ok: true };
  } catch (err) {
    if (err instanceof GmailError) {
      logger.warn({ reason: err.reason }, 'Gmail connect failed');
      return { ok: false, reason: 'exchange_failed' };
    }
    throw err;
  }
}

async function revokeQuietly(userId, encryptedToken) {
  try {
    await gmailClient.revokeToken(decrypt(encryptedToken));
    return true;
  } catch (err) {
    logger.warn({ userId, reason: err?.reason ?? err?.name }, 'Gmail token revoke failed (continuing)');
    return false;
  }
}

async function getStatus(userId) {
  return toStatus(await repo.findByUser(userId));
}

/** The user's own labels (not INBOX/SENT etc.), sorted by name. */
async function listLabels(userId) {
  const { refreshToken } = await getUsableAccount(userId);
  try {
    const labels = await gmailClient.listLabels(refreshToken);
    return labels
      .filter((l) => l.type === 'user')
      .map(({ id, name }) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch (err) {
    return handleGmailError(userId, err);
  }
}

/** Stores the chosen label ID (verified against Gmail). Changing it forces a full re-sync. */
async function selectLabel(userId, labelId) {
  const { account, refreshToken } = await getUsableAccount(userId);
  const labelNotFound = AppError.notFound('LABEL_NOT_FOUND', 'Label not found, please reselect');

  let label;
  try {
    label = await gmailClient.getLabel(refreshToken, labelId);
  } catch (err) {
    return handleGmailError(userId, err, { notFound: labelNotFound });
  }
  if (label.type !== 'user') {
    throw AppError.badRequest('LABEL_NOT_ALLOWED', 'Choose one of your own labels, not a system label');
  }

  const set = { labelId: label.id, labelName: label.name };
  if (account.labelId !== label.id) set.lastSyncedAt = null;
  return toStatus(await repo.update(userId, set));
}

/**
 * Revokes the token at Google (best effort) and deletes the connection.
 * deleteEmailData also removes this user's email_events and sender_rules.
 * Applications are always kept.
 */
async function disconnect(userId, { deleteEmailData = false } = {}) {
  const account = await repo.findByUserWithToken(userId);
  if (!account) throw notConnected();
  const revoked = await revokeQuietly(userId, account.encryptedRefreshToken);
  await repo.removeByUser(userId);
  if (deleteEmailData) {
    await Promise.all([
      emailEventRepository.deleteAllForUser(userId),
      senderRepository.deleteAllForUser(userId),
    ]);
  }
  logger.info({ userId, revoked, deleteEmailData }, 'Gmail disconnected');
  return { revoked, emailDataDeleted: deleteEmailData };
}

/** Records a completed sync. */
async function markSynced(userId, at = new Date()) {
  await repo.update(userId, { lastSyncedAt: at });
}

export const gmailService = {
  startConnect,
  completeConnect,
  getStatus,
  listLabels,
  selectLabel,
  disconnect,
  markSynced,
  getUsableAccount,
  handleGmailError,
};