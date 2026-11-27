# Files

Self-hosted file library with a Fastify API, SQLite database, and browser extension. The workspace uses pnpm 12 and Node 26 LTS (26.13 or later).

## Development

```sh
pnpm install
pnpm db:migrate
pnpm dev
```

The API listens on `http://localhost:3001`. The checked-in development environment files provide local defaults. Set `DATABASE_FILE` to use a different SQLite database; the default is `database/local.db` at the repository root.

```sh
pnpm build
pnpm lint
pnpm test
```

The API serves its interactive reference at `/api/docs` and the OpenAPI document at `/api/docs/json`.

Shared dependency versions live in the workspace catalog. Drizzle ORM and Kit use the same 1.0 RC version. Create migrations with `pnpm db:generate descriptive_name`; the name is required, and each migration lives in a timestamped folder under `apps/api/drizzle`.

The workspace uses TypeScript 7. Vite+ supplies the TypeScript Go checker for static checks. Node types use version 26 to match the runtime images.

## Architecture

- `apps/api`: Fastify REST API, Zod request/response schemas, OpenAPI, Drizzle ORM, SQLite, file processing, and authentication. Password and passkey login share the same session cookie.
- `apps/extension`: WXT browser extension.
- `docker/` and `docker-compose.coolify.yml`: production images and Coolify service definition. The API uses `pnpm deploy` and has a separate migration target.

The API owns database access and authorization. Database models live in `apps/api/src/db/schema` and HTTP schemas in `apps/api/src/schemas`.

## API caching

Search results and public shared-folder summaries and file pages use the existing API response cache. `API_CACHE_BACKEND` selects `memory` by default, or `redis` or `cloudflare`. `API_RESPONSE_CACHE_TTL_SECONDS` defaults to 300; `API_RESPONSE_CACHE_ENABLED=false` bypasses response caching.

Search cache keys include the caller, effective file-management permission, resolved scope, filters, sorting, pagination, and file/folder/tag revisions. Duplicate or reordered tag selections and omitted pagination defaults share entries. Validation, OAuth scopes, and collection access are checked before cache access. REST and MCP searches use the same cached data. Search HTTP responses remain private and `no-store`.

Public folder cache keys include the share identifier, route, and file-page options. Every request checks that the share exists and has not expired before reading cached data. Browser responses remain `no-store`. Cached summaries include the cover, file count, and current ZIP-download policy; cached pages contain only the public metadata.

Internal `getSetting()` calls share one parsed settings snapshot in each API process. Returned arrays are copied so callers cannot modify the snapshot. Reads inside a database transaction bypass the snapshot, preventing uncommitted values from surviving a rollback. This internal snapshot is separate from the configurable response cache.

Both response caches and the internal settings snapshot use the SQLite change token. Writes from this process or another database connection invalidate their entries, including direct metadata, membership, or settings edits. The token covers the whole database, so unrelated writes also cause cache misses.

## File lists

`GET /api/v1/files` uses `scope=personal` by default. Use `scope=all` to list every file or `scope=uploader&uploaderUuid=<uuid>` to list one uploader's files. All-files scope requires `canManageFiles`; uploader scope requires `canManageUsers`. The response includes the selected `user` for uploader scope. Use `sort=newest|oldest|name-asc|name-desc|largest|smallest` to sort before pagination; the default is `newest`. The optional `ip` parameter filters within the selected scope; using it with uploader scope also requires `canManageFiles`. The `admin=true` query parameter and `GET /api/v1/users/:uuid/files` route are removed.

`POST /api/v1/search` accepts the same scopes in its JSON body as `{"scope":{"kind":"all"}}` or `{"scope":{"kind":"uploader","uploaderUuid":"<uuid>"}}`. Omit `scope` to search your own files. Search applies filename, type, upload date, IP address, and sort options before pagination, and `count` reports the number of matching files. Use `{"ip":"192.0.2.1"}` for your own uploads, or combine `ip` with `scope`. In a shared folder, users without `canManageFiles` can search by IP only among files they uploaded. Searching one uploader by IP requires both `canManageUsers` and `canManageFiles`; searching all files by IP requires `canManageFiles`.

For deployment and upgrades, see [the Coolify runbook](ops/coolify/README.md).

## Invitations

Users with `canManageUsers` can issue and revoke invitations. Each invitation creates one account with the normal user role.

Generate an invitation code from the repository root:

```sh
pnpm invite
pnpm invite --expires-in 30 --origin https://files.example.com
```

Use `--origin` only when you operate a separate registration page at that origin. In the deployed API container, run:

```sh
node --import=tsx src/invite.ts --expires-in 7
```

The CLI uses the configured `DATABASE_FILE` and records the creator as the system. It does not require a running API or an administrator session, and it does not grant administrator privileges. Initial administrator setup still uses the instance admin environment variables.

Copy the code when it is created. Recipients submit it as `inviteCode` with a username and password to `POST /api/v1/auth/register`. Only the hash is stored.

Run `pnpm db:migrate` before starting this version. The invite migration hashes existing codes while preserving their validity and redemption state, and removes old invite codes from audit metadata. Use the repository migration command (also used by the deployment migration image), which supplies the hash function required by the migration. The API returns `inviteCode` only from invite creation; invite reads no longer return `identifier`. `DELETE /api/v1/invites/:uuid` now revokes an invitation while retaining its history.

## Folder sharing and sensitive content

Creating public folder links requires `canCreateFolderLinks`. Clients can read public metadata at `/api/v1/folders/public/:shareIdentifier`. Revoking a share preserves direct file URLs.

Folder deletion keeps files by default. Owners can opt to permanently delete their files that belong only to that folder, including quarantined files, after confirming the folder name. Files owned by other users or attached to another folder are preserved. Purging removes affected tag memberships and cached ZIP exports, refreshes collection views, and records a folder purge in the audit log.

Collaborators can view the folder, add and remove their own files, and leave the folder. Uploading still requires their normal upload permission. Only the owner manages the folder and its sharing. The collaborator API accepts either `{ "uuid": "…" }` or `{ "username": "…" }` when adding someone; its list excludes the owner's membership.

Folders support a sensitive-content flag for clients displaying previews.

## API keys

For delegated access from ChatGPT or another MCP client, use the [OAuth-protected MCP server](docs/security/mcp.md). It exposes named read and write tools, per-user consent, and revocable connections at `/api/oauth/connections`.

Create a named API key and copy its secret immediately. Send it in the `X-API-Key` request header.

Browser extensions and third-party uploaders can use API keys from any origin. Browser clients must omit cookies, for example with `fetch(url, { credentials: 'omit', headers: { 'X-API-Key': key } })`. Keep `TRUSTED_ORIGINS` limited to your website origins: only those origins can use session cookies and sign-in endpoints. ShareX and CLI clients without an `Origin` header also work without adding origins.

Selected capabilities are intersected with the account's current role permissions. **Follow all account permissions** also follows future role changes. These flags control additional capabilities; even an empty selection retains normal access to the account's own files and collections and is not read-only. Keys cannot manage other API keys: those endpoints require a signed-in session.

Key creation now returns a one-time `key` field. List and update responses include `inheritsPermissions` to distinguish inherited permissions from an explicit empty `scope`. Send `scope: null` to inherit permissions, or an array to select capabilities. Only hashes are stored, and key-management responses disable caching. No database migration is required for this change.

## User and role administration

Managing users requires `canManageUsers`. Assigning roles requires `canManageRoles`; leaving roles unselected during account creation assigns the default `user` role, while clearing an existing account's selection removes its roles.

Roles support named permission sets and storage quotas in bytes, MiB, GiB, or unlimited. Permissions combine across roles; the largest quota applies, and any unlimited role makes storage unlimited. Changes apply to existing members immediately. Built-in `admin` and `user` roles can have their permissions and quota edited, but cannot be renamed or deleted. The API rejects and rolls back changes that would remove the last active holder of an existing user-management or role-management permission.

**Purge content** requires both `canManageUsers` and `canManageFiles` and confirmation by typing the username. It deletes that user's owned files, folders, and tags, including their files in other people's shared collections, but preserves the account and files owned by other users. Purges are audited and invalidate affected usage and collection caches. There is no database migration for these changes.

## Audit log

Accounts with `canManageUsers` can filter audit events by action, target type, actor user ID, and inclusive UTC dates.

System events and events whose actor or API key has been deleted remain readable. This displays the API's recorded events, not a complete history of every file operation. API-key event IDs now use the key's public UUID, pagination has deterministic ordering, and audit responses disable caching. The instance secret is redacted from historical settings-event responses and from new audit records. No migration is required.

## Quarantine

Accounts with the Manage all files permission (`canManageFiles`) can quarantine and restore files.

Quarantine preserves folder and tag membership, replaces library previews with an unavailable indicator, excludes collection covers and ZIP exports, and records quarantine, restore, and bulk-delete actions in the audit log. Restoring makes the original links available again. Previously downloaded or externally cached copies cannot be recalled.

## IP bans

Accounts with `canManageIPBans` can manage bans for exact IPv4 and IPv6 addresses. Network ranges are not supported. Bans block uploads and authentication from the address; existing files remain available.

**Purge uploads** also requires `canManageFiles`. It permanently removes all uploads recorded against the address, including anonymous and quarantined files, while keeping the ban active. Review the uploads first, then type the address to confirm. Creation, edits, unbanning, and purging are recorded in the audit log.

## Thumbnail regeneration

Quarantined files, unsupported formats, and files the caller cannot manage are skipped.

The bulk regeneration API returns HTTP 200 with `regenerated`, `failed`, and `skipped` UUID arrays. It accepts up to 1,000 UUIDs and requires ownership or `canManageFiles`. Thumbnail generation must be enabled in settings, and FFmpeg must be available to the API.

## File sources

Files can store an optional free-form source, such as a post URL, artwork URL, artist name, or archive reference. Send `source` as a text field with `POST /api/v1/upload`, or as a JSON property when creating `POST /api/v1/upload-sessions`. Resumable uploads preserve it until completion. Existing clients can omit the field. Bulk upload does not accept source metadata.

```js
const body = new FormData();
body.append('source', 'https://www.pixiv.net/artworks/123456');
body.append('sourceCreator', 'Artist name');
body.append('file', file, filename);
```

Sources are trimmed, limited to 2,048 characters, and stored as `null` when blank or omitted. Extensions should send the original post or artwork permalink when available. The service stores the reference without fetching it or requiring a URL.

`PATCH /api/v1/files/:uuid` accepts `{ "source": "reference" }`; `null` or blank clears it, and an omitted property leaves it unchanged. Only the owner can update it. Public shares omit sources, including folder covers.

Files also support an optional **Creator / artist** name, stored separately as `sourceCreator`. Owners can edit or clear either field independently. Creator names are trimmed and limited to 200 characters; blank or `null` clears the name. Uploads, resumable upload sessions, MCP uploads, and `PATCH /api/v1/files/:uuid` accept `sourceCreator`. Both fields are omitted from public shares. Run `pnpm db:migrate` before deployment to add the nullable creator columns; existing files retain their source references and start without a creator name.

The API also supports **Creator profile URL** (`sourceCreatorUrl`, HTTP(S), up to 2,048 characters), **Source title** (`sourceTitle`, up to 500 characters), **Source notes** (`sourceNotes`, plain text, up to 4,000 characters), and **Original publication date** (`sourcePublishedDate`, a valid `YYYY-MM-DD` date). Publication dates have no time or timezone and do not change the upload date. All fields are optional; blank or `null` clears an individual field, and omitted properties remain unchanged. These fields follow the same owner-editing and public-share privacy rules as the source reference. Run `pnpm db:migrate` before deploying the source-details change.

The multipart upload, resumable upload, and MCP upload APIs accept all six source fields. MCP clients can fill or clear them with `files_update_source`, and retrieve them with `files_get` or file search/list tools. Updating existing files requires the `files:write` OAuth scope; uploading metadata with a new file uses `files:upload`. No source metadata is fetched or inferred automatically.

Uploading the same file again fills missing source metadata fields for the authenticated owner but preserves existing values. Anonymous duplicate uploads never change existing source metadata. Run `pnpm db:migrate` before deploying this version.

Source text supports a case-insensitive substring match or an exact, case-sensitive match of the complete stored reference. Free-text artist names and archive references work alongside URLs. Domain filters match HTTP(S) hostnames, ignore case, ports, a trailing dot, and the `www.` prefix, and keep other subdomains separate. Enter a hostname such as `pixiv.net`, without a protocol or path.

`POST /api/v1/search` accepts `source: { "kind": "contains", "value": "artist" }`, or `source: { "kind": "exact", "value": "https://example.com/post/123" }`, plus optional `sourceDomain: "example.com"` and `sourceCreator: { "kind": "exact", "value": "Artist name" }` filters. Creator filters support `contains` and `exact`; both ignore case. These filters apply before counting and pagination and use the existing search scope permissions. The MCP `files_search` tool accepts the same fields. Existing sources remain searchable without reindexing.

## Resumable uploads

Resumable uploads use chunks. Sessions expire after 24 hours.

## URL uploads and media limits

`POST /api/v1/upload-from-url` requires upload permission and accepts public HTTPS URLs on port 443. Downloads have a two-minute deadline, including DNS resolution, at most three redirects, and a 90 MiB limit or the lower instance limit. Each redirect is validated and each connection uses a pinned public IP address. The API permits four URL uploads at once, with at most two per account. Excess requests return `429` with `Retry-After: 5`.

Post-processing and thumbnail generation each permit two active jobs and 32 queued jobs per API process. Queue overflow marks processing as failed; the stored file remains available for retry. FFmpeg uses an allowlist of input formats and the local-file protocol, rejects frames above 40 million pixels, and limits each invocation to 30 seconds with forced termination after one additional second. Thumbnails fit within 320 × 320 pixels. Large or unsupported media can remain stored even when preview generation fails.

The Coolify and staging Compose definitions cap the API container at 256 processes and threads, 1 GiB of memory, and two CPUs. These limits take effect when the API container is recreated. Deployments outside these Compose definitions need equivalent runtime limits.

## Live processing updates

The API emits upload assembly and file-processing events.

Preview processing status is stored in file metadata and returned by file lists, search, shared folders, and file details. Pending and failed indicators survive refreshes and browser restarts; successful regeneration clears failures. Files created before status tracking retain an unknown status, and disabled or unsupported previews are skipped. At API startup, interrupted pending jobs are marked failed so they can be retried. Preview jobs run inside a single API process; concurrent regeneration requests for the same file share one job.

The processing-status change includes a database migration. Run the normal API migration command before starting the updated server.

### Development tooling

Vite+ provides the build, test, lint, and format commands. Run `pnpm test`,
`pnpm test:coverage`, `pnpm lint`, or `pnpm format` from the workspace root.
Lint and formatting settings live inline in the root and package `vite.config.ts` files,
including the Neon presets and package-specific rules. Vite+ also manages the Git hooks in `.vite-hooks`: pre-commit
formats and lints staged files, then runs workspace type checks and builds. The commit-msg hook validates the commit message.
`pnpm install` installs the hook dispatcher; set `VP_GIT_HOOKS=0` to skip it in CI or containers.
When upgrading an existing checkout using Husky, run `git config --unset core.hooksPath`
once, then `pnpm run prepare` to install the Vite+ dispatcher.

Keep `vite-plus`, the Vite core override, and `@vitest/coverage-v8` aligned when upgrading.
`build:check` uses Vite+ type checking. TypeScript 7 provides editor tooling. `tsx` runs the API in development and production.

Workspace commands use `vp run`. Type-check and build tasks are cached; changing their inputs
invalidates the cache, and build outputs are restored on a cache hit. Dev servers, database commands,
formatting, and tests run without task caching. Use `pnpm exec vp run --no-cache -r build` to force a build.
