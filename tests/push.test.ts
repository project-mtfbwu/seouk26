// Web Push crypto checked against the published test vector (RFC 8291, Appendix A),
// plus VAPID JWT verification (RFC 8292), time zones for the reminder cron, and minute fitting.
import { describe, expect, it } from 'vitest';
import { b64u, encryptPush, localNow, unb64u, vapidAuth } from '../worker/push';
import { fitMinutes } from '../worker/ai';

describe('RFC 8291 aes128gcm', () => {
  it('matches Appendix A byte for byte', async () => {
    const out = await encryptPush(
      new TextEncoder().encode('When I grow up, I want to be a watermelon'),
      unb64u('BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4'),
      unb64u('BTBZMqHH6r4Tts7J_aSIgg'),
      {
        asPrivate: unb64u('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'),
        asPublic: unb64u('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8'),
        salt: unb64u('DGv6ra1nlYgDCS1FRnbzlw'),
      },
    );
    expect(b64u(out)).toBe('DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
  });
});

describe('RFC 8292 VAPID', () => {
  it('signs a JWT the public key verifies, for the push service origin', async () => {
    const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair;
    const pub = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey) as ArrayBuffer);
    const d = (await crypto.subtle.exportKey('jwk', kp.privateKey)).d!;
    const header = await vapidAuth('https://fcm.googleapis.com/fcm/send/abc', { VAPID_PUBLIC: b64u(pub), VAPID_PRIVATE: d, VAPID_SUBJECT: 'https://example.org' });
    const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(header)!;
    const claims = JSON.parse(new TextDecoder().decode(unb64u(m[2])));
    expect(claims.aud).toBe('https://fcm.googleapis.com');
    expect(claims.exp).toBeGreaterThan(Date.now() / 1000);
    const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, kp.publicKey, unb64u(m[3]), new TextEncoder().encode(`${m[1]}.${m[2]}`));
    expect(ok).toBe(true);
    expect(m[4]).toBe(b64u(pub));
  });
});

describe('reminder cron time zones', () => {
  it('finds the local minute, weekday and day in a zone', () => {
    const t = new Date(Date.UTC(2026, 11, 11, 2, 0)); // 02:00 UTC Fri = 07:30 Fri in Kolkata, 18:00 Thu in Los Angeles
    expect(localNow('Asia/Kolkata', t)).toEqual({ minute: 7 * 60 + 30, weekday: 5, epochDay: Math.round(Date.UTC(2026, 11, 11) / 86400000) });
    expect(localNow('America/Los_Angeles', t)).toMatchObject({ minute: 18 * 60, weekday: 4 });
  });
});

describe('AI step minutes', () => {
  it('always sum exactly to the target, whole and at least 1', () => {
    for (const [raw, target] of [[[5, 5, 5, 5, 5, 5], 30], [[3, 7, 2], 15], [[0, -1, 99], 20], [[1, 1, 1, 1], 3], [[10, 10], 7]] as [number[], number][]) {
      const out = fitMinutes(raw, target);
      expect(out.reduce((a, b) => a + b, 0)).toBe(target);
      expect(out.filter((x) => x > 0).every((x) => Number.isInteger(x) && x >= 1)).toBe(true);
    }
    expect(fitMinutes([5, 5, 5, 5, 5, 5], 30)).toEqual([5, 5, 5, 5, 5, 5]);
  });
});
