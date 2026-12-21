// Pure email-body cleaner: prefer text/plain, convert HTML to text, strip
// quoted replies and tracking links, collapse whitespace, truncate.
// No I/O. The result is sent to the AI and then discarded, never stored.
import { convert } from 'html-to-text';

const MIN_USEFUL_PLAIN = 20;

/** HTML -> readable text, without image/link URLs. */
export function htmlToPlain(html) {
  return convert(String(html ?? ''), {
    wordwrap: false,
    selectors: [
      { selector: 'img', format: 'skip' },
      { selector: 'a', options: { ignoreHref: true } },
      { selector: 'style', format: 'skip' },
      { selector: 'script', format: 'skip' },
      { selector: 'head', format: 'skip' },
    ],
  });
}

/** Cuts everything from the first quoted-reply marker on. */
export function stripQuotedReplies(text) {
  const lines = String(text ?? '').split(/\r?\n/);
  const out = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    const next = (lines[i + 1] ?? '').trim();
    const joined = `${line} ${next}`;
    const isReplyHeader =
      /^On .+wrote:$/i.test(line) ||
      (/^On .+/i.test(line) && /wrote:$/i.test(joined) && line.length < 200) ||
      /^-{2,}\s*Original Message\s*-{2,}$/i.test(line) ||
      /^-{2,}\s*Forwarded message\s*-{2,}$/i.test(line) ||
      (/^From:\s.+/i.test(line) && /^(Sent|Date):\s/i.test(next));
    if (isReplyHeader) break;
    if (line.startsWith('>')) continue; // quoted line
    out.push(lines[i]);
  }
  return out.join('\n');
}

/** Replaces URLs (often long tracking links) with "[link: host]". */
export function stripLinks(text) {
  return String(text ?? '').replace(/\bhttps?:\/\/[^\s<>"')\]]+/gi, (url) => {
    try {
      return `[link: ${new URL(url).hostname.replace(/^www\./, '')}]`;
    } catch {
      return '[link]';
    }
  });
}

export function collapseWhitespace(text) {
  return String(text ?? '')
    .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '') // zero-width and soft hyphens
    .replace(/\u00A0/g, ' ')
    .split(/\r?\n/)
    .map((l) => l.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function truncate(text, maxChars) {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, Math.max(0, maxChars - 14)).trimEnd()}\n[truncated]`;
}

/** { plain, html } -> cleaned text of at most maxChars characters. */
export function cleanEmailBody({ plain = '', html = '' } = {}, maxChars = 6000) {
  const base = plain.trim().length >= MIN_USEFUL_PLAIN ? plain : html ? htmlToPlain(html) : plain;
  return truncate(collapseWhitespace(stripLinks(stripQuotedReplies(base))), maxChars);
}