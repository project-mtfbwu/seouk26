/**
 * E-mails the owner when someone asks for access or joins, through Cloudflare Email Service
 * (the send_email binding), from the seouk26.com domain, to the owner's address only.
 * If e-mail isn't set up yet, the request is still saved and shows in Admin; nothing fails.
 */
export type MailEnv = {
  MAILER?: { send(m: unknown): Promise<void> };
  OWNER_EMAILS?: string;
  NOTIFY_TO?: string;   // secret: where to send (comma-separated); defaults to OWNER_EMAILS
  NOTIFY_FROM?: string; // var: sender on the seouk26.com domain
};

const enc = (s: string) => /^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${btoa(String.fromCharCode(...new TextEncoder().encode(s)))}?=`;
const b64lines = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/.{76}/g, '$&\r\n');

/** A plain-text MIME message. Every field is already stripped of control characters by the caller. */
export function accessMail(from: string, to: string, r: { email: string; name: string; note: string; at: number }, origin: string, kind: 'request' | 'joined' = 'request') {
  const when = new Date(r.at).toUTCString();
  const text = [
    kind === 'joined' ? `${r.name || r.email} joined seouk26.` : `${r.name || 'Someone'} asked for access to seouk26.`,
    '',
    `E-mail: ${r.email}`,
    r.name ? `Name: ${r.name}` : '',
    r.note ? `Note: ${r.note}` : '',
    `When: ${when}`,
    '',
    kind === 'joined' ? `See who's in, or remove them: ${origin}/#/admin` : `Approve or dismiss: ${origin}/#/admin`,
    '(Admin, signed in as the owner.)',
  ].filter((l, i, a) => l || a[i - 1]).join('\r\n');
  const id = `<${crypto.randomUUID()}@${from.split('@')[1]}>`;
  return [
    `From: seouk26 <${from}>`,
    `To: ${to}`,
    `Reply-To: ${r.email}`,
    `Subject: ${enc(`${kind === 'joined' ? 'Joined' : 'Access request'}: ${r.name ? `${r.name} (${r.email})` : r.email}`)}`,
    `Message-ID: ${id}`,
    `Date: ${when}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    b64lines(text),
  ].join('\r\n');
}

export async function notifyRequest(env: MailEnv, r: { email: string; name: string; note: string; at: number }, origin: string, kind: 'request' | 'joined' = 'request') {
  if (!env.MAILER) return 'off';
  const from = env.NOTIFY_FROM || 'hey@seouk26.com';
  const to = (env.NOTIFY_TO || env.OWNER_EMAILS || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!to.length) return 'no recipient';
  let sent = 0;
  for (const t of to) {
    // Email Service's structured send; the subject and body come from the same builder as the MIME form
    const mime = accessMail(from, t, r, origin, kind);
    const subject = `${kind === 'joined' ? 'Joined' : 'Access request'}: ${r.name ? `${r.name} (${r.email})` : r.email}`;
    const text = new TextDecoder().decode(Uint8Array.from(atob(mime.split('\r\n\r\n')[1].replace(/\r\n/g, '')), (c) => c.charCodeAt(0)));
    try { await env.MAILER.send({ to: t, from: { email: from, name: 'seouk26' }, replyTo: r.email, subject, text }); sent++; }
    catch (e) { console.log('access mail not sent:', (e as { code?: string }).code ?? (e as Error).message); }
  }
  return sent ? 'sent' : 'failed';
}
