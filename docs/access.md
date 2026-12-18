# Who gets in, and how the owner hears about it

Updated 17 Dec 2026.

## How it works now

- **Cloudflare Access proves who someone is.** It sends a one-time code to their e-mail.
- **The app decides whether they get in** (`worker/members.ts`).
  - Owners (the `OWNER_EMAILS` secret) always get in.
  - So do members: people in the `members` table with status approved.
  - Everyone else sees **"You're on the list"**. The journal API answers them with 403.
- **Automatic places:** the first `AUTO_APPROVE` people (default 10, set in `wrangler.jsonc`) who log in are let in straight away.
- **After that, people wait.** One pending request is saved, and the owner gets an e-mail.
- **The owner decides in Settings:**
  - **Access requests** lists pending people with Approve and ×.
  - **People** shows everyone who's in, how they got in, and Remove / Let back in.
  - **Access log** records every request, approval, automatic join, dismissal and removal: who acted, and when. It's stored in the `access_log` table.
- **The two testers who were already on the sign-in list** were added as members "added at the start".

## Two things only the owner can do in Cloudflare

### 1. Turn on e-mail, so you get notified

Without this, requests still appear in Settings, but no e-mail is sent.

1. Cloudflare dashboard → **seouk26.com** → **Email** → **Email Routing** → **Enable**. This adds the mail records for the domain.
2. **Destination addresses** → add the inbox you read, such as your Gmail. Click the link in the verification e-mail Cloudflare sends.
3. Optional: **Routing rules** → create `hey@seouk26.com` → forward to that inbox, so people can write to hey@seouk26.com too.
4. The app sends from `hey@seouk26.com` to the addresses in `OWNER_EMAILS`, so your login e-mail must be a verified destination. To send somewhere else, set the `NOTIFY_TO` secret.

### 2. Anyone can get a login code (done, 17 Dec 2026)

The "seouk26 friends" sign-in rule includes **Everyone**, and `"ACCESS_OPEN": "1"` is set in `wrangler.jsonc`.
Cloudflare sends a code to any e-mail; seouk26's own gate decides who gets in. Approve, add and remove people on the **Admin** page; nothing to do in Cloudflare.

To go back to an invite-only list: remove the **Everyone** rule from "seouk26 friends" and set `"ACCESS_OPEN": "0"`.

After that, the first 10 people get in by themselves, the rest wait for you, and you get an e-mail each time.

The app enforces membership on its own. It was built and tested before this switch is turned on, so opening the login doesn't open the journals.

## Login moved to seouk26.com (18 Dec 2026)

seouk26.com no longer uses Cloudflare Access. The login is the app's own:

- **Page:** `seouk26.com/login`. Type your e-mail, get a 6-digit code from `hey@seouk26.com`, type it in.
- **Bot check:** Cloudflare Turnstile widget "seouk26 login", verified by the Worker. Its secret is the Worker secret `TURNSTILE_SECRET`.
- **Limits:**
  - a code lasts 10 minutes and allows 5 tries;
  - at most 5 codes per hour per e-mail and 20 per hour per IP;
  - a Cloudflare rate-limit rule allows 5 login requests per 10 s per IP.
- **Session:** an `sk_session` cookie that lasts 400 days. It is HttpOnly and Secure, and the database stores only its hash. Log out ends it. Removing a person in Admin ends all of their sessions.
- **E-mail:** Cloudflare Email Sending is set up for seouk26.com. It uses the Worker's `MAILER` binding, and Cloudflare manages the `cf-bounce` DKIM/SPF records and DMARC.
- **Edge (Cloudflare dashboard → SSL/TLS → Edge Certificates):** Always Use HTTPS is on and the minimum TLS is 1.2. The Worker also sends HSTS for one year.
- **Old Cloudflare Access logins:** the Worker still accepts them until they expire. It checks the token's signature, audience, issuer and expiry itself.
- **workers.dev:** `seouk26.project-mtfbwu.workers.dev` is still behind Cloudflare Access app "seouk26" (policies "me" and "seouk26 friends").

**To go back to Cloudflare Access:** add `seouk26.com/api`, `seouk26.com/api/*` and `seouk26.com/login` back to that Access app's destinations.
