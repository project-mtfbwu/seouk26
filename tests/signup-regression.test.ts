import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { requestPublic, type RequestsEnv } from '../worker/requests';
import { onFirstLogin } from '../worker/members';

// Real SQLite statements against a disposable fixture, with the D1 methods
// used by these handlers. No production DB, no real mail or credentials.
function fixture(limit = 10) {
  const sql = new DatabaseSync(':memory:');
  for (const name of ['0007_access_requests.sql', '0008_members.sql']) {
    sql.exec(readFileSync(new URL('../migrations/' + name, import.meta.url), 'utf8'));
  }
  function prepare(statement: string, args: any[] = []): any {
    return {
      bind: (...values: any[]) => prepare(statement, values),
      first: async () => sql.prepare(statement).get(...args) ?? null,
      run: async () => ({ meta: { changes: Number(sql.prepare(statement).run(...args).changes) } }),
      exec: () => {
        if (/^SELECT/i.test(statement)) return { results: sql.prepare(statement).all(...args) };
        return { results: [], meta: { changes: Number(sql.prepare(statement).run(...args).changes) } };
      },
    };
  }
  const mail: any[] = [];
  const env = {
    DB: { prepare, batch: async (statements: any[]) => {
      sql.exec('BEGIN');
      try { const result = statements.map(s => s.exec()); sql.exec('COMMIT'); return result; }
      catch (e) { sql.exec('ROLLBACK'); throw e; }
    } },
    ACCOUNT_SECRET: 'test-secret', ACCESS_OPEN: '1', AUTO_APPROVE: String(limit),
    OWNER_EMAILS: 'owner@example.test', MAILER: { send: async (m: unknown) => { mail.push(m); } },
  } as unknown as RequestsEnv;
  const post = (email: string, ip = 'fixture-ip', extra = {}) => requestPublic.request(
    '/', { method: 'POST', headers: { 'content-type': 'application/json', 'x-seouk26': '1', 'cf-connecting-ip': ip },
      body: JSON.stringify({ email, name: 'Fixture', note: 'Testing', ...extra }) }, env);
  return { sql, env, mail, post };
}

describe('access request regression', () => {
  it('records an eligible request BEFORE OTP, alerts owner once, and deduplicates retries', async () => {
    const { sql, mail, post, env } = fixture();
    const email = 'eligible@example.test';
    const first = await post(email);
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ ok: true, open: true });
    expect(sql.prepare('SELECT email,status FROM access_requests').all()).toEqual([{ email, status: 'pending' }]);
    expect(sql.prepare('SELECT action FROM access_log').all()).toEqual([{ action: 'requested' }]);
    expect(mail).toHaveLength(1);
    expect(mail[0].to).toBe('owner@example.test');
    expect((await (await post(email)).json()).open).toBe(true);
    expect(sql.prepare('SELECT COUNT(*) AS n FROM access_requests').get()).toEqual({ n: 1 });
    expect(mail).toHaveLength(1);
    expect(await onFirstLogin(env, email, 'https://example.test')).toBe('member');
    expect(sql.prepare('SELECT status FROM access_requests WHERE email=?').get(email)).toEqual({ status: 'approved' });
    expect(mail).toHaveLength(2);
  });

  it('persists the waitlist request when the cap is zero and refuses invalid email', async () => {
    const { sql, mail, post } = fixture(0);
    const response = await post('waiting@example.test');
    expect(await response.json()).toEqual({ ok: true, open: false });
    expect(mail).toHaveLength(1);
    expect((await post('bad')).status).toBe(400);
    expect(sql.prepare('SELECT COUNT(*) AS n FROM access_requests').get()).toEqual({ n: 1 });
  });

  it('allows a retry at the IP limit without adding a duplicate or alert', async () => {
    const { sql, mail, post } = fixture();
    for (const n of [1, 2, 3]) expect((await post(`user${n}@example.test`)).status).toBe(200);
    expect((await post('user4@example.test')).status).toBe(429);
    expect((await post('user1@example.test')).status).toBe(200);
    expect(sql.prepare('SELECT COUNT(*) AS n FROM access_requests').get()).toEqual({ n: 3 });
    expect(mail).toHaveLength(3);
  });
});

describe('automatic capacity', () => {
  it('admits at most ten when 15 verified applicants arrive simultaneously', async () => {
    const { sql, env, mail } = fixture();
    const emails = Array.from({ length: 15 }, (_, i) => `concurrent-${i}@example.test`);
    const results = await Promise.all(emails.map(email => onFirstLogin(env, email, 'https://example.test')));
    expect(results.filter(x => x === 'member')).toHaveLength(10);
    expect(results.filter(x => x === 'waiting')).toHaveLength(5);
    expect(sql.prepare("SELECT COUNT(*) AS n FROM members WHERE via='auto'").get()).toEqual({ n: 10 });
    expect(sql.prepare("SELECT COUNT(*) AS n FROM access_log WHERE action='auto-approved'").get()).toEqual({ n: 10 });
    expect(mail.filter(m => m.subject.startsWith('Joined:'))).toHaveLength(10);
    sql.prepare("UPDATE members SET status='removed' WHERE email=?").run(emails[0]);
    expect(await onFirstLogin(env, emails[0], 'https://example.test')).toBe('waiting');
    expect(await onFirstLogin(env, 'late@example.test', 'https://example.test')).toBe('waiting');
    expect(sql.prepare("SELECT COUNT(*) AS n FROM members WHERE via='auto'").get()).toEqual({ n: 10 });
  });
});
