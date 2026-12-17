import { describe, expect, it } from 'vitest';
import { accessMail, notifyRequest } from '../worker/notify';

const dec = (raw: string) => new TextDecoder().decode(Uint8Array.from(atob(raw.split('\r\n\r\n')[1].replace(/\r\n/g, '')), (c) => c.charCodeAt(0)));

describe('access request e-mail', () => {
  const r = { email: 'friend@example.com', name: 'Priya Ś', note: 'Saw it on X', at: Date.UTC(2026, 11, 17, 10) };
  const m = accessMail('hey@seouk26.com', 'owner@example.com', r, 'https://seouk26.com');
  it('has the right headers, with a non-ASCII name encoded', () => {
    expect(m).toMatch(/^From: seouk26 <hey@seouk26.com>\r\nTo: owner@example.com\r\nReply-To: friend@example.com\r\n/);
    expect(m).toMatch(/Subject: =\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=\r\n/);
    expect(m).toContain('Content-Type: text/plain; charset=UTF-8');
  });
  it('the body names the person and links to approve', () => {
    const body = dec(m);
    expect(body).toContain('Priya Ś asked for access');
    expect(body).toContain('E-mail: friend@example.com');
    expect(body).toContain('Note: Saw it on X');
    expect(body).toContain('https://seouk26.com/#/settings');
  });
  it('does nothing when e-mail is not set up', async () => {
    expect(await notifyRequest({}, r, 'https://seouk26.com')).toBe('off');
    expect(await notifyRequest({ MAILER: { send: async () => {} } }, r, 'x')).toBe('no recipient');
  });
});
