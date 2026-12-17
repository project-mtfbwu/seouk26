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
