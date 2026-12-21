import { describe, it, expect } from 'vitest';
import {
  cleanEmailBody,
  htmlToPlain,
  stripQuotedReplies,
  stripLinks,
  collapseWhitespace,
} from '../../src/modules/emails/processors/bodyCleaner.js';
import { extractBodyParts } from '../../src/modules/gmail/gmail.client.js';

const b64 = (s) => Buffer.from(s, 'utf8').toString('base64url');

describe('extractBodyParts', () => {
  it('finds text/plain and text/html in nested multipart and skips attachments', () => {
    const payload = {
      mimeType: 'multipart/mixed',
      parts: [
        {
          mimeType: 'multipart/alternative',
          parts: [
            { mimeType: 'text/plain', body: { data: b64('Hello plain ✓') } },
            { mimeType: 'text/html', body: { data: b64('<p>Hello html</p>') } },
          ],
        },
        { mimeType: 'text/plain', filename: 'resume.txt', body: { attachmentId: 'A1' } },
      ],
    };
    expect(extractBodyParts(payload)).toEqual({ plain: 'Hello plain ✓', html: '<p>Hello html</p>' });
  });

  it('handles a single-part message and an empty payload', () => {
    expect(extractBodyParts({ mimeType: 'text/html', body: { data: b64('<b>Hi</b>') } })).toEqual({ plain: '', html: '<b>Hi</b>' });
    expect(extractBodyParts(undefined)).toEqual({ plain: '', html: '' });
  });
});

describe('bodyCleaner', () => {
  it('prefers text/plain when it has content', () => {
    expect(cleanEmailBody({ plain: 'Your interview is on Monday at 10am.', html: '<p>ignored</p>' })).toBe(
      'Your interview is on Monday at 10am.',
    );
  });

  it('falls back to HTML, dropping scripts, styles, images and link URLs', () => {
    const html = `<html><head><style>.x{color:red}</style><script>track()</script></head>
      <body><p>Hi Sai,</p><p>Please complete the <a href="https://track.example.com/c?u=123&id=abc">assessment</a>.</p>
      <img src="https://pixel.example.com/open.gif"></body></html>`;
    const out = cleanEmailBody({ plain: '  ', html });
    expect(out).toContain('Hi Sai,');
    expect(out).toContain('Please complete the assessment.');
    expect(out).not.toMatch(/track\(|color:red|pixel|u=123/);
    expect(htmlToPlain('<p>a</p><p>b</p>')).toMatch(/a\s*\n+\s*b/);
  });

  it('strips quoted replies in common formats', () => {
    expect(stripQuotedReplies('Thanks!\n\nOn Mon, 3 Mar 2026 at 10:00, HR <hr@x.com> wrote:\n> old text')).toBe('Thanks!\n');
    expect(stripQuotedReplies('Thanks!\nOn Mon, 3 Mar 2026 at 10:00, Very Long Recruiter Name\n<hr@x.com> wrote:\nold')).toBe('Thanks!');
    expect(stripQuotedReplies('New\n-----Original Message-----\nOld')).toBe('New');
    expect(stripQuotedReplies('New\nFrom: HR <hr@x.com>\nSent: Monday\nOld')).toBe('New');
    expect(stripQuotedReplies('Keep\n> quoted\n>> deeper\nKeep too')).toBe('Keep\nKeep too');
    expect(stripQuotedReplies('From: is a word I use\nnormal line')).toBe('From: is a word I use\nnormal line');
  });

  it('replaces tracking links with their host', () => {
    expect(stripLinks('Apply: https://www.greenhouse.io/track?id=abc&utm=1 now')).toBe('Apply: [link: greenhouse.io] now');
  });

  it('collapses whitespace and removes invisible characters', () => {
    expect(collapseWhitespace('a\u200B b  \n\n\n\n  c\u00A0d')).toBe('a b\n\nc d');
  });

  it('truncates to the configured length', () => {
    const out = cleanEmailBody({ plain: 'word '.repeat(5000) }, 600);
    expect(out.length).toBeLessThanOrEqual(600);
    expect(out.endsWith('[truncated]')).toBe(true);
  });
});