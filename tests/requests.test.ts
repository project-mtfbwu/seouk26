import { describe, expect, it } from 'vitest';
import { allowEmail } from '../worker/requests';

const env = { CF_ACCOUNT_ID: 'acc', FRIENDS_POLICY_ID: 'pol', ACCESS_ADMIN_TOKEN: 'tok' } as never;
function fakeApi(include: { email: { email: string } }[]) {
  const calls: { method: string; body?: unknown }[] = [];
  const f = (async (_url: string, init?: RequestInit) => {
    calls.push({ method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined });
    expect((init?.headers as Record<string, string>).authorization).toBe('Bearer tok');
    return new Response(JSON.stringify({ result: { name: 'friends', decision: 'allow', include, exclude: [], require: [], session_duration: '730h' } }));
  }) as typeof fetch;
  return { f, calls };
}
describe('approving an access request', () => {
  it('adds the e-mail to the policy, keeping everyone already there', async () => {
    const { f, calls } = fakeApi([{ email: { email: 'a@x.test' } }]);
    await allowEmail(env, 'new@x.test', f);
    expect(calls.map((c) => c.method)).toEqual(['GET', 'PUT']);
    expect((calls[1].body as { include: unknown[] }).include).toEqual([{ email: { email: 'a@x.test' } }, { email: { email: 'new@x.test' } }]);
  });
  it('does nothing when the e-mail is already allowed', async () => {
    const { f, calls } = fakeApi([{ email: { email: 'New@x.test' } }]);
    await allowEmail(env, 'new@x.test', f);
    expect(calls.map((c) => c.method)).toEqual(['GET']);
  });
});
