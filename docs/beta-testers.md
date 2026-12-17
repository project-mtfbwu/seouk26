# seouk26 beta: how to start, and who can see what

**Link:** https://seouk26.com · **How to use it:** https://seouk26.com/guide

## Start (2 minutes)

1. Open the link on your phone, tap **Log in** and enter the e-mail you were invited with. Type the code we e-mail you.
2. Your journal opens straight away. It's empty and it's yours only. You stay logged in on that phone.
3. Add it to your Home Screen so it opens like an app. On iPhone in Safari: Share → **Add to Home Screen**.
4. Optional but wise: Settings → Recovery phrase → **Show recovery phrase**. Write the 12 words down. They're your spare key.

## Who can see your journal

| | |
|---|---|
| Other testers | **No.** Each person has their own journal and their own key |
| The app's owner | Technically possible: the server keeps a sealed copy of your key so the e-mail code alone can open your journal on any phone. The owner doesn't open journals |
| Cloudflare (hosting) | Encrypted data only |

- Your entries, voice notes and videos are encrypted on your phone (XChaCha20-Poly1305) before they're uploaded. The server stores only scrambled data.
- Nobody else's entries ever appear in your app, and yours never appear in theirs.

## Good to know

- **New phone or laptop:** log in with your e-mail code. Your journal is there.
- **AI features** (transcribe, translate, overview, chat) send the text or audio they work on through the server to Cloudflare Workers AI, then discard it. Leave AI off in Settings if you'd rather it didn't.
- **Share links** show one entry to whoever has the link, until it expires or you turn it off.
- **What the server can still see about you:** your e-mail at sign-in, roughly how many entries and files you have and how big they are, when you sync, and reminder times if you set them.
- **Log out** (Settings → Account) removes the journal from that device. It stays safe in your account.

Found a bug? Send a screenshot and what you tapped to the person who invited you.
