// Read side for stored email records. No Express.
import { emailEventRepository } from './emailEvent.repository.js';

const iso = (d) => (d ? new Date(d).toISOString() : null);

function toEmailResponse(e) {
  return {
    id: e.id,
    gmailMessageId: e.gmailMessageId,
    threadId: e.threadId ?? null,
    fromAddress: e.fromAddress ?? null,
    fromDomain: e.fromDomain ?? null,
    subject: e.subject ?? '',
    receivedAt: iso(e.receivedAt),
    status: e.status,
    applicationId: e.applicationId ? String(e.applicationId) : null,
    matchMethod: e.matchMethod ?? null,
    applyOutcome: e.applyOutcome ?? null,
    reviewReason: e.reviewReason ?? null,
    candidateApplicationIds: (e.candidateApplicationIds ?? []).map(String),
    ai: e.aiResult ?? null, // validated extraction; never contains the body
    aiMeta: e.aiMeta
      ? {
          provider: e.aiMeta.provider,
          model: e.aiMeta.model,
          promptVersion: e.aiMeta.promptVersion,
          extractedAt: iso(e.aiMeta.extractedAt),
        }
      : null,
    confidence: e.confidence ?? null,
    retryCount: e.retryCount ?? 0,
    error: e.error ?? null,
    createdAt: iso(e.createdAt),
    updatedAt: iso(e.updatedAt),
  };
}

async function list(userId, query) {
  const { page, limit } = query;
  const { items, total } = await emailEventRepository.list(userId, query);
  return { items: items.map(toEmailResponse), page, limit, total, totalPages: Math.ceil(total / limit) };
}

export { toEmailResponse };
export const emailService = { list };