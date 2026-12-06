<p align="center">
  <img src="apps/frontend/public/og/site.png" width="900" alt="chibisafe. Your files, your space.">
</p>

<p align="center">
  <a href="#whats-new-in-v7"><img src="https://img.shields.io/badge/chibisafe-v7-4169e1?style=flat-square" alt="chibisafe v7"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue?style=flat-square" alt="MIT license"></a>
  <a href="https://discord.gg/5g6vgwn"><img src="https://img.shields.io/badge/Chat%20%2F%20Support-Discord-5865F2?style=flat-square&amp;logo=discord&amp;logoColor=white" alt="Chat and support on Discord"></a>
  <a href="https://www.patreon.com/pitu"><img src="https://img.shields.io/badge/Support-Patreon-ff424d?style=flat-square&amp;logo=patreon&amp;logoColor=white" alt="Support chibisafe on Patreon"></a>
  <a href="https://buymeacoffee.com/kana"><img src="https://img.shields.io/badge/Support-Buy%20me%20a%20coffee-ffdd00?style=flat-square&amp;logo=buymeacoffee&amp;logoColor=black" alt="Support chibisafe on Buy Me a Coffee"></a>
</p>

# chibisafe

[Documentation](https://chibisafe.app/docs/intro) · [Upgrade from v6](https://chibisafe.app/docs/installation/upgrade-from-v6)

## What is chibisafe?

chibisafe is a self-hosted file library and sharing service. Upload a screenshot, video, document, or archive and get a link you can send to anyone. Organize your files with folders and tags, browse them in a media gallery, or share a collection with one link.

Run it as a personal library, an invite-only instance, or a public uploader. Manage accounts, quotas, upload rules, and instance settings from the dashboard.

_If you fork/deploy your own instance it would mean a lot if you were to keep either the GitHub logo to our repo or a link to it 💖_

---

<p align="center">
  <img src="https://repobeats.axiom.co/api/embed/ef349e2a33281ebd0e289a666892597deb08ee1a.svg" alt="chibisafe repository activity">
</p>

## Features

- 📤 **Drop in a batch.** Upload screenshots, recordings, and archives to your library or drag them straight into a folder or tag.
- 🖼️ **Browse your media.** Switch between a masonry gallery and a sortable list. Zoom into images, play video and audio, and preview PDFs and text in your browser.
- 🗂️ **Find and organize files.** Filter by name, type, date, or tag. Nest tags, put the same file in several folders, and update memberships or delete files in bulk.
- 🔗 **Share one file or a whole folder.** Copy a direct link to the original, or send a browsable folder link with a ZIP download when enabled.
- 👥 **Choose who gets access.** Keep a personal library, open registration, send single-use invites, or let guests upload.
- 🎛️ **Set your own limits.** Assign custom roles, set storage quotas, and choose which file extensions and upload sizes your instance accepts.
- 🛡️ **Moderate from the dashboard.** Quarantine and restore uploads or block individual IP addresses.
- ⚡ **Upload from the desktop or a script.** Generate a [ShareX config](https://chibisafe.app/docs/integrations/sharex) for screenshots and recordings, or build an uploader with [API keys and the REST API](https://chibisafe.app/docs/integrations/uploads).

## What's new in v7?

- **Rebuilt library and upload queue.** Paste files from the clipboard, resume interrupted uploads, and follow upload progress and thumbnail status.
- **Collaborative folders and richer shares.** Add collaborators to a folder, set expiry dates on public links, and share links with generated social previews. Sensitive folders can hide previews until the viewer chooses to reveal them.
- **Source and creator details.** Record a source link or reference, creator, publication date, and notes. Find related uploads by source or creator.
- **Account and access controls.** Sign in with passkeys or add an authenticator app to password sign-in, manage active sessions, scope API keys, and review administrative actions in the audit log.
- **Statistics and automation.** See your library's storage, upload activity, and duplicates. The API also includes an [OAuth-protected MCP server](https://chibisafe.app/docs/integrations/mcp) for scoped access from compatible clients.

---

## Installing and running chibisafe

We recommend running chibisafe with Docker. Set your initial administrator credentials when configuring a fresh instance.

- [Running chibisafe with Docker](https://chibisafe.app/docs/installation/running-with-docker)
- [Setting up an HTTPS reverse proxy](https://chibisafe.app/docs/installation/reverse-proxy)
- [Configuring storage and backups](https://chibisafe.app/docs/installation/storage-and-backups)
- [Upgrading from v6](https://chibisafe.app/docs/installation/upgrade-from-v6)

For more setup guides, see [Install & Upgrade](https://chibisafe.app/docs/category/installation).

## Development

See the [development guide](https://chibisafe.app/docs/contributing/development) for local setup, workspace commands, and standalone frontend builds. Local development defaults to `database/local.db` at the repository root.

## Architecture

See the [architecture guide](https://chibisafe.app/docs/contributing/architecture) for how the frontend, API, and storage fit together.

- [`apps/frontend`](apps/frontend) builds the React frontend with Vite and Nitro.
- [`apps/api`](apps/api) defines its database models in [`src/db/schema`](apps/api/src/db/schema) and its Zod HTTP schemas in [`src/schemas`](apps/api/src/schemas).

## API and operations

[API and integration guides](https://chibisafe.app/docs/category/integrations) · [Administration guides](https://chibisafe.app/docs/category/administration) · [Troubleshooting](https://chibisafe.app/docs/administration/troubleshooting)

The release workflow attaches `openapi.json` after publishing the tagged image. Use that tag to refresh the API reference and open a guides pull request. [Guides update instructions](https://github.com/chibisafe/guides#update-the-api-reference)

When anonymous uploads are enabled, the homepage uses resumable sessions for files at or above the multipart limit. API clients can create a guest session without cookies or an API key. Send the returned `sessionToken` in `X-Upload-Session-Token` when uploading chunks, checking status, or canceling. The completed status includes the uploaded file in `result`.

Select **Files without folders** in the file filters to find unassigned uploads. API clients can include `{"withoutFolders":true}` in `POST /api/v1/search`.

Open **Settings → Password** to set up an authenticator app. Confirm with your current password and the six-digit code, then save the one-time recovery codes. Enabling two-factor authentication signs out your other sessions. Passkey sign-in is still available.

When password sign-in returns `TWO_FACTOR_REQUIRED`, send the authenticator or recovery code in the `code` field of `POST /api/v1/auth/login`. Keep the instance's `JWT_SECRET` or configured signing secret stable so the API can decrypt authenticator keys. Run `pnpm db:migrate` before deploying these changes.


## Author

**chibisafe** © [Pitu](https://github.com/Pitu), Released under the [MIT](https://github.com/chibisafe/chibisafe/blob/master/LICENSE) License.<br>
Authored and maintained by Pitu. The v7 backend was built by [iCrawl](https://github.com/iCrawl).

<a href="https://github.com/chibisafe/chibisafe/graphs/contributors">
	<img src="https://contrib.rocks/image?repo=chibisafe/chibisafe" />
</a>
