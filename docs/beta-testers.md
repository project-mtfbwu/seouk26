# seouk26 beta: how to start, and who can see what

**Link:** https://seouk26.project-mtfbwu.workers.dev

## Start (2 minutes)

1. Open the link on your phone and sign in with the e-mail you were invited with. You'll get a one-time code by e-mail.
2. Your journal opens straight away. It's empty and it's yours only.
3. **Lock it with a passkey (do this first).** Tap **Lock with passkey** on the card at the top of the Journal, or go to Settings → Privacy. Confirm with Face ID / Touch ID.
4. Optional: in Safari, tap Share → **Add to Home Screen** so it opens like an app.
5. Optional but wise: Settings → Recovery phrase → **Show recovery phrase**. Write the 12 words down. They're your spare key if you ever lose your passkey.

## Who can see your journal

| | Before you lock | After you lock with a passkey |
|---|---|---|
| Other testers | No | No |
| The app's owner | Technically yes: the server keeps a copy of your key so you can sign in anywhere | **No.** The server only keeps a copy it can't open |
| Cloudflare (hosting) | Encrypted data only | Encrypted data only |

- Your entries, voice notes and videos are encrypted on your phone (XChaCha20-Poly1305) before they're uploaded. The server stores only scrambled data.
- Nobody else's entries ever appear in your app, and yours never appear in theirs.

## Good to know

- **New phone or laptop:** sign in, then tap **Unlock with passkey**. Passkeys sync through iCloud Keychain or Google Password Manager. If a device can't use your passkey, choose **Use my recovery phrase**.
- **If you lose every passkey AND your recovery phrase, nobody can get your journal back,** not even the owner. That's the point of the lock.
- **AI features** (transcribe, translate, overview, chat) send the text or audio they work on through the server to Cloudflare Workers AI, then discard it. Nothing is stored, but the server sees it while it works. Leave AI off in Settings if you'd rather it didn't.
- **Share links** show one entry to whoever has the link, until it expires or you turn it off. With **Show preview** on, the first line and a thumbnail are readable to anyone who has the link.
- **What the server can still see about you:** your e-mail at sign-in, roughly how many entries and files you have and how big they are, when you sync, and reminder times if you set them.
- **Log out** (Settings → Account) removes the journal from that device. Your journal stays safe on the server, locked.

Found a bug? Send a screenshot and what you tapped to the person who invited you.
