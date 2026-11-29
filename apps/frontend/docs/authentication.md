# Authentication and account API

## User flow

- `/auth/login` accepts username and password. `src/actions/login.ts` calls `POST /api/v1/auth/login`, copies the backend `files.session_token` cookie to the frontend response, and navigates to the sanitized requested route or `/uploads`. On plain HTTP in development, the frontend uses Lax without Secure or Partitioned so LAN browsers accept the cookie. Production preserves the backend attributes. The form displays validation, backend, and connection errors.
- The parent layout reuses a verified viewer for 30 seconds within a browser session, then validates identity through `GET /api/v1/users/me` when a session cookie exists. The `_default` guard redirects missing or backend-rejected sessions to `/auth/login?redirect_url=...` before protected loaders or dashboard components run. The return path preserves the local pathname and query string. A `403`, backend outage, or network failure remains a retryable route error, not a login redirect. The backend still enforces permissions on every operation.
- Navigation and library controls share the sanitized server-loaded `ViewerContext` (UUID, username, permissions, impersonation flag, backup-session cookie presence), avoiding a second browser identity query. Route invalidation refreshes this identity. Logout calls `POST /api/v1/auth/logout` for each distinct active/backup browser token, expires partitioned and unpartitioned local session cookies after revocation succeeds, and navigates to login. Failed logout retains the cookies for retry and displays an error.
- Browser OpenAPI calls use same origin `/api/v1/*` with credentials. `src/routes/api.$.ts` proxies them to `BASE_API_URL` in development and production. A client middleware turns `401` responses into a session-expired error and redirects once to login with the current pathname and query. Shared query retry rules, including the file-search overrides, do not retry that error. Authentication pages do not redirect themselves; `403` responses retain their normal permission-error handling.
- Login checks for the backup admin-session cookie and offers the existing Return to admin banner when present, preserving recovery after an impersonated session expires. No session cookie or secret is serialized to the browser.
- A normal unfiltered `/uploads` refresh reads identity and files on the server, then opens SSE on the client. The impersonation banner checks recovery only when the server reports a backup-session cookie. The initial search result seeds the query cache. A rejected identity stops before search, SSE, and dashboard queries. A search `401` after successful identity validation also redirects; other search failures show a retryable route error instead of silently initiating a second browser search.

See [Account settings](account-settings.md) for the settings modal, registration, passkeys, and full API-key management.

See [Frontend security hardening](security-hardening.md) for media containment, impersonation/API-key proxy guards, trusted client IP forwarding, request limits, redirect normalization, public HTTPS origin handling, and the isolated Node SSE transport. The earlier verification notes below record behavior at the time of those tests.

## Account API

| Frontend operation | Backend endpoint |
| --- | --- |
| Create API key | `POST /api/v1/users/me/api-keys` |
| Edit API key | `PATCH /api/v1/users/me/api-keys/{keyId}` |
| List API keys | `GET /api/v1/users/me/api-keys` |
| Delete API key | `DELETE /api/v1/users/me/api-keys/{keyId}` |
| Admin create user | `POST /api/v1/users` |

The settings modal uses paginated query data and refreshes it after mutations.

## Backend contract gaps

- Password changes use `PATCH /api/v1/users/me` with `oldPassword` and `newPassword`; see [account settings](account-settings.md).
- The refreshed API contract returns a one-time `key` from creation. Creation and editing are implemented in the settings modal.
- Ordinary backend API responses can rotate a session cookie. Server OpenAPI reads now forward that cookie to the browser and reuse it within the current request. Parallel frontend requests and late streaming cookie updates still depend on backend rotation semantics.

## Key files

- `src/actions/login.ts`, `src/actions/logout.ts`, `src/utils/auth.ts`: session actions, cookie names, redirect validation.
- `src/lib/openAPIServer.ts`, `src/lib/openAPIClient.ts`, `src/routes/api.$.ts`: server, browser, and proxy transports.
- `src/routes/_default._dashboard.tsx`, `src/lib/session.functions.ts`: route guard and navbar identity.
- `src/components/settings/ApiKeySettings.tsx`: API key management; legacy account routes redirect into the modal.
- `src/actions/createUserAsAdmin.ts`: admin user creation.

## Session safeguards across the app

- `openAPIClient` is the protected browser client; `publicAPIClient` serves public shares and passkey login options without session redirects. Public routes (`/`, `/share/*`) use optional identity, so a failed identity lookup cannot prevent public content loading. Signed-out public pages do not mount the dashboard sidebar or account Settings modal. `/style` requires a validated session before its development-only route runs; missing or rejected sessions redirect to login with the return path. Backend public-link errors remain visible in the share page.
- `protectedAPIServer` preserves a backend `401` as `SessionExpiredError`. SSR queries and remaining protected server-function loaders use `sessionResult` and `loadProtected` to redirect using the route location, never an RPC URL. Client navigation queries use the session-aware browser client and render their destination immediately. Uploads, folder/tag detail pages, users, and IP-ban pages use this flow. Quarantine uses the session-aware browser client through the shared admin file browser. Non-authentication errors remain route errors; quarantine and ban failures no longer appear as empty data.
- Protected form actions preserve `status: 401` in their existing error results; client handlers process it before invalidation. Library and impersonation actions preserve the same status. No mutation is replayed after login. Logout requires a successful backend revocation response for every represented token before clearing cookies; the current backend returns 204 for an absent token too. A 401 is retained as an error because it may represent an IP/permission rejection rather than revocation.
- `sessionExpiry.ts` coordinates one browser redirect and cleanup callbacks. The upload provider stops active/queued transfers and saves per-owner recovery metadata before navigation. Login recovery still requires selecting the original files; file contents are not persisted. Local-storage failures retain the existing warning and cannot guarantee recovery.
- Multipart XHR `401`s trigger the same flow without retry or chunk reconciliation. Upload processing polls stop on session expiry. Other upload retry behavior and the backend chunk protocol are unchanged.
- SSE opens normally without an extra identity request. On stream errors, a deduplicated session probe (at most once per five seconds, with a 30-second request timeout) redirects only on confirmed `401`. Network failures, `403`, and server outages do not force login. Cleanup closes the stream and cancels pending probes.

## Refresh regression coverage

`AUTH_TEST_BASE_URL=http://localhost:24424 pnpm exec node --import=tsx --test tests/navigation-auth.test.mjs` checks a running development server: signed-out style, uploads, account, and admin navigation redirects to login, return queries survive, and public home/share pages render without dashboard or account controls. These HTTP tests are skipped when the URL is unset.

`src/utils/sessionQueries.test.ts` covers sanitized return paths, the safe viewer projection, `401` versus `403`/server/network failures, and real QueryClient search attempts with both retry policies. The existing redirect tests remain in `tests/auth.test.mjs`. Production HTTP checks against a local mock backend verified that missing cookies make zero backend calls, expired sessions make only `/users/me`, valid sessions make `/users/me` plus `/search`, and search-time expiry redirects with the original query. Additional production HTTP checks verified preserved login destinations for all seven protected loader routes, including sessions rejected after identity succeeded. Public-share HTML still renders when optional identity returns `401`, `403`, or `503`. Permission and server errors render a retry control without redirecting. Login retains the return path with and without an admin backup cookie. These checks used Node because the bundled server encountered an Undici `markAsUncloneable` error under Bun; browser automation was unavailable. Protected browser OpenAPI requests, protected server loaders/actions, XHR uploads, and confirmed SSE session failures now share the expiry flow.

## Verification

`bun test` passes redirect validation tests. The TanStack Start build and TypeScript check pass. Unauthenticated dashboard requests redirect with the return path. Browser smoke checks with a temporary admin account reached every implemented dashboard route, fetched the current user through the client API, and confirmed login and logout on localhost and the HTTP LAN address. Folder creation and chunk upload succeeded; their test records were deleted. API key deletion was not exercised because the test account had no disposable key.

The cache ownership, cross-tab identity broadcasts, and mutation invalidation rules are documented in [Navigation performance](navigation-performance.md).
