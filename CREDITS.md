# Credits

- **PrivacyNotes** by Lifetime Labs ([LifetimeLabsHQ/PrivacyNotes.app](https://github.com/LifetimeLabsHQ/PrivacyNotes.app), AGPL-3.0): the product model this project follows (a BIP-39 phrase as identity, keys derived on the device, a server that stores only `{id, pubkey, ciphertext, nonce}`). No source files were copied; this is a fresh implementation for Cloudflare.
- **Codicons** by Microsoft ([@vscode/codicons](https://github.com/microsoft/vscode-codicons)), licensed CC BY 4.0. Used for all icons.
- **VS Code Default Light+ / Dark+** colour values (MIT, Microsoft) are the basis of `src/design/tokens.json`.
- **@noble/ciphers, @noble/hashes, @noble/ed25519, @scure/bip39** by Paul Miller (MIT): all cryptography.
- **Hono** (MIT): Worker routing.
