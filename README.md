<p align="center">
  <img src=".github/assets/readme-banner.png" width="900" alt="chibisafe. Your files, your space.">
</p>

<p align="center">
  <a href="#whats-new-in-v7"><img src="https://img.shields.io/badge/chibisafe-v7-4169e1?style=flat-square" alt="chibisafe v7"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue?style=flat-square" alt="MIT license"></a>
  <a href="https://discord.gg/5g6vgwn"><img src="https://img.shields.io/badge/Chat%20%2F%20Support-Discord-5865F2?style=flat-square&amp;logo=discord&amp;logoColor=white" alt="Chat and support on Discord"></a>
  <a href="https://www.patreon.com/pitu"><img src="https://img.shields.io/badge/Support-Patreon-ff424d?style=flat-square&amp;logo=patreon&amp;logoColor=white" alt="Support chibisafe on Patreon"></a>
  <a href="https://buymeacoffee.com/kana"><img src="https://img.shields.io/badge/Support-Buy%20me%20a%20coffee-ffdd00?style=flat-square&amp;logo=buymeacoffee&amp;logoColor=black" alt="Support chibisafe on Buy Me a Coffee"></a>
</p>

# chibisafe

chibisafe is a free, open-source file library you host yourself. Paste a screenshot and get a link, drop a batch of videos into a shared folder, or finally sort out what’s in “Homework”.

[Install with Docker](https://chibisafe.app/docs/installation/running-with-docker) · [Documentation](https://chibisafe.app/docs/intro) · [Upgrade from v6](https://chibisafe.app/docs/installation/upgrade-from-v6)

## What can you do with chibisafe?

- **Tag it once, find it two ways.** Make **Luffy** a child of **One Piece**. Tag a picture with just **Luffy** and it shows up when you filter by **One Piece**, too. [Set up nested tags](https://chibisafe.app/docs/library/folders-and-tags#create-a-tag-hierarchy)
- **Clean up a whole batch.** Select files and open **Actions → Manage folders and tags** to add or remove folders and tags in one go. A file can live in several folders without extra copies.
- **Find the recording you forgot to name.** Filter by video and upload date, narrow by tag, or choose **Files without folders** to catch anything you missed. You can also search by creator or source.
- **Resume interrupted uploads.** Pause a large transfer and pick up where you left off. After a reload, sign back into the same account and reselect the original file while the [upload session](https://chibisafe.app/docs/library/upload-files#resume-a-transfer) is active. The server keeps the chunks it already received.
- **Send notifications with webhooks.** In admin settings, open **Webhooks** to tell Discord about new uploads, alert yourself when storage runs low, or send JSON to your own service. Choose the events and which file details to include.
- **Browse and share.** Switch between a masonry gallery and a sortable list. Preview images, video, audio, PDFs, and text. Send a direct link or [share a folder](https://chibisafe.app/docs/library/sharing) with an optional expiry and ZIP download.
- **Run it for yourself, friends, or the public.** Invite users, allow guest uploads, set roles and quotas, restrict file types and sizes, quarantine files, and block IPs from the dashboard.
- **Bring your own tools.** Upload screenshots with [ShareX](https://chibisafe.app/docs/integrations/sharex), script uploads with the [REST API](https://chibisafe.app/docs/integrations/uploads), or connect an [MCP client](https://chibisafe.app/docs/integrations/mcp).

## What's new in v7?

- **Rebuilt library and upload queue.** Drag files straight into a folder or tag and track transfers and thumbnail generation separately.
- **Collaborative folders and richer shares.** Add collaborators to a folder, set expiry dates on public links, and share links with generated social previews. Sensitive folders can hide previews until the viewer chooses to reveal them.
- **Source and creator details.** Record a source link or reference, creator, publication date, and notes. Find related uploads by source or creator.
- **Account and access controls.** Sign in with passkeys or add an authenticator app to password sign-in, manage active sessions, scope API keys, and review administrative actions in the audit log.
- **Library statistics.** See how much storage you use, track upload activity, and spot duplicates.

---

## Installing and running chibisafe

We recommend running chibisafe with Docker. Set your initial administrator credentials when configuring a fresh instance.

- [Running chibisafe with Docker](https://chibisafe.app/docs/installation/running-with-docker)
- [Setting up an HTTPS reverse proxy](https://chibisafe.app/docs/installation/reverse-proxy)
- [Configuring storage and backups](https://chibisafe.app/docs/installation/storage-and-backups)
- [Upgrading from v6](https://chibisafe.app/docs/installation/upgrade-from-v6)

[Install & Upgrade](https://chibisafe.app/docs/category/installation) · [Administration guides](https://chibisafe.app/docs/category/administration) · [Troubleshooting](https://chibisafe.app/docs/administration/troubleshooting)

## Development

See the [development guide](https://chibisafe.app/docs/contributing/development) for local setup, workspace commands, and standalone frontend builds. Local development defaults to `database/local.db` at the repository root.

[API and integration guides](https://chibisafe.app/docs/category/integrations) · [Update the API reference](https://github.com/chibisafe/guides#update-the-api-reference)

## Architecture

See the [architecture guide](https://chibisafe.app/docs/contributing/architecture) for how the frontend, API, and storage fit together.

- [`apps/frontend`](apps/frontend) builds the React frontend with Vite and Nitro.
- [`apps/api`](apps/api) defines its database models in [`src/db/schema`](apps/api/src/db/schema) and its Zod HTTP schemas in [`src/schemas`](apps/api/src/schemas).

<p align="center">
  <img src="https://repobeats.axiom.co/api/embed/ef349e2a33281ebd0e289a666892597deb08ee1a.svg" alt="chibisafe repository activity">
</p>

## Author

_If you host or fork chibisafe, we’d love it if you kept a link back to the project. 💖_

**chibisafe** © [Pitu](https://github.com/Pitu), Released under the [MIT](https://github.com/chibisafe/chibisafe/blob/master/LICENSE) License.<br>
Authored and maintained by Pitu. The v7 backend was built by [iCrawl](https://github.com/iCrawl).

<a href="https://github.com/chibisafe/chibisafe/graphs/contributors">
	<img src="https://contrib.rocks/image?repo=chibisafe/chibisafe" />
</a>
