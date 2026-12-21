// The ONLY file that imports googleapis. Thin wrapper: no business rules,
// no database. Every Google error is translated into a GmailError.
import { google } from 'googleapis';
import { env } from '../../config/env.js';
import { GmailError, toGmailError } from './gmail.errors.js';

export const GMAIL_READONLY_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
const REQUEST_TIMEOUT_MS = 15_000;

function oauthClient() {
  // Fail loudly instead of sending Google a URL with an empty client_id
  // (happens if an outdated config/env.js does not declare these variables).
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.GOOGLE_REDIRECT_URI) {
    throw new Error(
      'Gmail OAuth is not configured: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REDIRECT_URI ' +
        'must be declared in src/config/env.js and set in .env',
    );
  }
  // Options object: the positional (id, secret, uri) form is deprecated.
  return new google.auth.OAuth2({
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
    redirectUri: env.GOOGLE_REDIRECT_URI,
  });
}

function gmailFor(refreshToken) {
  const auth = oauthClient();
  auth.setCredentials({ refresh_token: refreshToken });
  return google.gmail({ version: 'v1', auth, timeout: REQUEST_TIMEOUT_MS });
}

async function call(fn) {
  try {
    return await fn();
  } catch (err) {
    throw toGmailError(err);
  }
}

/** URL of Google's consent screen. `prompt=consent` makes Google return a refresh token. */
function buildAuthUrl(state) {
  return oauthClient().generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: [GMAIL_READONLY_SCOPE],
    include_granted_scopes: false,
    state,
  });
}

/** Exchanges the callback code. Returns { refreshToken|null, scopes: string[] }. */
async function exchangeCode(code) {
  const { tokens } = await call(() => oauthClient().getToken(code));
  return {
    refreshToken: tokens.refresh_token ?? null,
    scopes: String(tokens.scope ?? '').split(' ').filter(Boolean),
  };
}

async function getProfileEmail(refreshToken) {
  const res = await call(() => gmailFor(refreshToken).users.getProfile({ userId: 'me' }));
  const email = res.data?.emailAddress;
  if (!email) throw new GmailError('unknown', 'Gmail profile has no email address');
  return email.toLowerCase();
}

/** All labels: [{ id, name, type: 'user'|'system' }]. */
async function listLabels(refreshToken) {
  const res = await call(() => gmailFor(refreshToken).users.labels.list({ userId: 'me' }));
  return (res.data?.labels ?? []).map((l) => ({ id: l.id, name: l.name, type: l.type }));
}

/** One label by id. Throws GmailError('not_found') if it does not exist. */
async function getLabel(refreshToken, labelId) {
  const res = await call(() => gmailFor(refreshToken).users.labels.get({ userId: 'me', id: labelId }));
  return { id: res.data.id, name: res.data.name, type: res.data.type };
}

/**
 * Opens one authenticated mailbox session. All calls share one OAuth client,
 * so the access token is refreshed once per session, not once per call.
 * Retrieval is by label ID only: the `q` search parameter is never used.
 */
function openMailbox(refreshToken) {
  const gmail = gmailFor(refreshToken);

  return {
    async getLabel(labelId) {
      const res = await call(() => gmail.users.labels.get({ userId: 'me', id: labelId }));
      return { id: res.data.id, name: res.data.name, type: res.data.type };
    },

    /** One page of message IDs under the label, newest first. */
    async listMessageIds(labelId, pageToken) {
      const res = await call(() =>
        gmail.users.messages.list({
          userId: 'me',
          labelIds: [labelId],
          maxResults: 500,
          includeSpamTrash: false,
          ...(pageToken ? { pageToken } : {}),
        }),
      );
      return {
        messages: (res.data?.messages ?? []).map((m) => ({ id: m.id, threadId: m.threadId })),
        nextPageToken: res.data?.nextPageToken ?? null,
      };
    },

    /** Headers only (From, Subject, Date): the body is never requested here. */
    async getMessageMetadata(messageId) {
      const res = await call(() =>
        gmail.users.messages.get({
          userId: 'me',
          id: messageId,
          format: 'metadata',
          metadataHeaders: ['From', 'Subject', 'Date'],
        }),
      );
      const headers = {};
      for (const h of res.data?.payload?.headers ?? []) {
        const name = String(h.name).toLowerCase();
        if (!(name in headers)) headers[name] = h.value ?? '';
      }
      return {
        id: res.data.id,
        threadId: res.data.threadId,
        internalDate: res.data.internalDate ? Number(res.data.internalDate) : null,
        from: headers.from ?? '',
        subject: headers.subject ?? '',
        date: headers.date ?? '',
      };
    },

    /**
     * The body as { plain, html } strings (either may be ''). Used only at
     * processing time; callers must never store or log it. Attachments skipped.
     */
    async getMessageBody(messageId) {
      const res = await call(() => gmail.users.messages.get({ userId: 'me', id: messageId, format: 'full' }));
      return extractBodyParts(res.data?.payload);
    },
  };
}

/** Pure: walks a Gmail MIME tree and decodes the first text/plain and text/html parts. */
export function extractBodyParts(payload) {
  const found = { plain: '', html: '' };
  const decode = (data) => Buffer.from(String(data), 'base64url').toString('utf8');
  const visit = (part) => {
    if (!part || (found.plain && found.html)) return;
    const isAttachment = Boolean(part.filename) || Boolean(part.body?.attachmentId);
    if (!isAttachment && part.body?.data) {
      if (part.mimeType === 'text/plain' && !found.plain) found.plain = decode(part.body.data);
      if (part.mimeType === 'text/html' && !found.html) found.html = decode(part.body.data);
    }
    for (const child of part.parts ?? []) visit(child);
  };
  visit(payload);
  return found;
}

/** Revokes the grant at Google. */
async function revokeToken(refreshToken) {
  await call(() => oauthClient().revokeToken(refreshToken));
}

export const gmailClient = {
  buildAuthUrl,
  exchangeCode,
  getProfileEmail,
  listLabels,
  getLabel,
  openMailbox,
  revokeToken,
};