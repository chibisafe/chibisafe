# Frontend security hardening

Implemented on 2026-10-02 following the 2026-10-01 audit. This patch changes the frontend and its deployment configuration. It does not modify the sibling backend or regenerate the OpenAPI contract.

The frontend now contains active media served through its supported entry points, checks administration routes consistently, guards impersonation and API-key requests, preserves trusted client attribution and rotated cookies, revokes both browser sessions at logout, and bounds control requests. Backend authorization remains necessary, especially for requests that bypass this frontend and permission changes during impersonation.

## Audit finding status

| Finding | Frontend or deployment change | Remaining backend responsibility |
| --- | --- | --- |
| SA01 Active uploaded documents | Media-only CSP sandbox on frontend proxy responses; HTML and document SVG scripts are blocked while SVG image previews still render | Apply equivalent isolation to any independently exposed backend/media URL; a separate cookie-free media origin remains the stronger deployment model |
| SA02 Higher privileged impersonation | Server function and browser API preflight fetch the target's roles and reject any permission the actor lacks; unavailable permission data fails closed | Enforce the ceiling atomically in the API and throughout the impersonation session, including role changes |
| SA03 Impersonated API-key management | All API-key methods through the frontend reject impersonated identity; All browser API paths go through this guard | Reject impersonated key management at the API itself, including independently reachable endpoints |
| SA04 Mixed-case administration URLs | Prefix detection and permission lookup use the same case normalization | Keep existing authoritative API authorization |
| SA05 Client IP controls | Strip untrusted forwarding headers, forward runtime client IP and user agent, and accept an overwritten edge header only from configured peers | Correct proxy trust configuration and additional account-based throttling remain important; deployments without runtime peer information need adapter support |
| SA06 Capability logging | Redact invite/share/redirect/return query values and public-share path identifiers, including encoded route segments | Review backend logs and existing retained log copies independently |
| SA07 Redirect normalization | Check the parsed origin and decoded pathname after normalization; reject protocol-relative paths, backslashes, and authentication loops | None for the frontend helper |
| SA08 Impersonated logout | Frontend logout revokes each distinct active/backup token using the existing logout endpoint, then clears cookies; failures retain browser cookies for retry | API logout should revoke related sessions itself; this frontend performs two requests rather than an atomic backend operation |
| SA09 HTML response policy | Private/no-store for SSR HTML, redirects, RPC and sensitive account API responses; framing denial and a limited CSP for frontend HTML | Preserve appropriate policies at independent entry points and caches |

## Media containment

`src/utils/securityHeaders.server.ts` applies the media policy to both clean media URLs and legacy `/api/media/*` responses without buffering their bodies or changing range/cache metadata. All Docker media traffic now goes through the frontend, which overrides the upstream media CSP.

The sandbox omits `allow-scripts` and `allow-same-origin`. Its resource policy denies active content and forms, permits local/data/blob images and local/blob media, and permits inline styling for ordinary SVG rendering. Framing is denied. The frontend HTML policy is separate and permits the framework's existing hydration scripts; it does not pretend to be a complete script CSP.

Recognized audio/video response MIME types use the same restrictive resource policy without the `sandbox` directive. A sandbox gives the browser's native player an opaque origin, which can cause its own media fetch to fail CORS checks when opening a direct video URL. The exception uses the actual response MIME type, normalized for case and parameters, rather than the URL extension. HTML, SVG, absent/unknown MIME types, and generic binary responses remain sandboxed even at an `.mp4` URL. `nosniff`, framing denial, indexing restrictions, byte ranges, cache validators, and upstream download dispositions are preserved. This change does not add codec support or change backend access checks.

A 304 response without a MIME type omits CSP so revalidation retains the cached representation's policy. Applying a new blanket sandbox to that response would break a previously playable cached video. Active documents retain the sandbox from their original response.

Native PDF previews use a MIME-specific exception for successful `application/pdf` responses: no CSP sandbox, `frame-ancestors 'self'`, and `X-Frame-Options: SAMEORIGIN`. The remaining resource restrictions and `nosniff` stay in place. The same-origin media preview URL pins the MIME type to PDF even when the stored extension differs; it never serves an HTML document with a relaxed HTML policy. HTML, SVG, unknown MIME types and error responses remain sandboxed. Typeless 304s also omit X-Frame-Options so a cached PDF retains its same-origin framing policy. See [file previews](file-preview.md#pdf-previews).

The browser proof covers directly opened HTML and SVG documents through both entry points, and an SVG rendered as an image. Range responses retain 206 status and `Content-Range`. Backend quarantine cache revalidation is preserved. Media served from a configured external `VITE_BASE_API_URL` does not pass through these controls and requires isolation or equivalent headers at that service.

## Administration and account guards

Dashboard authorization now detects mixed-case `/admin` prefixes and normalizes the section for the permission helper. A member requesting `/Admin/users` is denied before the users query; custom management permissions remain separate.

Impersonation fetches `GET /api/v1/users/{uuid}` and each assigned `GET /api/v1/roles/{uuid}`, compares all role permissions with the actor's effective permissions, and rejects disabled targets, missing roles, lookup failures, or a permission increase. The current API requires `canManageRoles` to inspect role permissions, so this frontend temporarily requires both user and role management to start impersonation. It does not assume that a user manager is a full administrator. A backend eligibility response could restore permitted impersonation for user-only managers without this additional inspection permission.

The preflight is shared by the server function and `POST /api/v1/auth/impersonate` through the API proxy. API-key list/create/edit/delete requests first verify `/api/v1/users/me` and reject impersonation. In Docker, all `/api/*` calls go through the frontend so browser calls receive the same guard. Upload/SSE/search/media bodies remain streamed through the shared proxy.

Cross-origin API-key clients and their CORS preflights can also use ordinary API routes through the frontend.
`apiProxyHeaders.server.ts` removes ambient browser cookies and preserves Origin for backend CORS checks. Session
rotation cannot add cookies to these key requests. Foreign-origin cookie-only requests and sensitive account routes
remain blocked; backend authentication and API-key scopes still determine whether an upload is permitted.

These are additional controls at our entry point. An attacker who can reach the backend directly can bypass them. A target's roles can also change between frontend inspection and backend session creation or during a session. Those cases need the backend team's authoritative fix.

## Trusted client identity and public origin

`src/utils/serverRequestContext.server.ts` stores client identity and rotated cookies in request-local async context. The common OpenAPI client and standalone API proxy strip caller-provided `Forwarded`, `X-Forwarded-*`, and other common client-IP headers, then send a single validated `X-Forwarded-For` plus the user agent to the configured backend.

By default, forwarding uses the runtime's connection address. `FRONTEND_TRUST_PROXY_HOPS` enables an exact number of
trusted edge hops, counted from the right of `X-Forwarded-For`, matching the backend website's policy. Zero ignores
caller forwarding entirely. Invalid/missing chains fall back to the peer; without a runtime peer, headers are not trusted.

Compose defaults to one external HTTPS edge and binds frontend ingress to host loopback. Keep access restricted to the
actual edge when trusting hops, especially with a remote/containerized proxy. The frontend sends one sanitized address
and the backend trusts the frontend connection on loopback (`TRUST_PROXY=loopback`). The previous bundled Caddy,
`CADDY_TRUSTED_PROXIES`, `FRONTEND_TRUSTED_PROXY_IPS`, and custom client-IP header are no longer used. See [Docker deployment](docker.md).

`PUBLIC_ORIGIN` supplies the canonical frontend origin for CSRF and browser-proxy checks when TLS terminates before internal HTTP. The server validates that this is an HTTP(S) origin without credentials/path/query, preserves the request path/body, and replaces the internal scheme/host/port. Without it, the request's runtime URL is used. Caller-provided scheme/host forwarding headers do not select this configured public origin. Docker already supplies `PUBLIC_ORIGIN`; standalone HTTPS proxy deployments should supply it too.

## Cookie lifecycle

The common server API client propagates backend session rotation to the browser and records the new token for later calls within the same frontend request. The specialized impersonation client uses the same implementation with explicit backup-cookie forwarding. Session tokens stay in server context and cookies, never in hydrated query data. Concurrent frontend requests do not share this mutable state.

Logout captures both browser tokens and calls the existing backend logout endpoint once per distinct token. It suppresses intermediate cookie clearing and clears both browser cookies only after every request succeeds. A network/server failure or a 401 retains the cookies so the operation can be retried; a permission/IP rejection must not be mistaken for confirmed revocation. The current backend's logout endpoint is idempotent and returns 204 even for an absent token. Backend session revocation must remain authoritative; request-local rotation propagation does not solve all parallel-request rotation races or late streaming cookie changes.

## Request and mutation bounds

`src/utils/serverFunctionLimits.server.ts` bounds RPC and sensitive account API bodies to 1 MiB before framework deserialization. It checks declared length and also counts streamed bytes, so omitting or understating `Content-Length` does not bypass the limit. Oversized requests return 413 and cancel the body. The frontend applies the limit at the sole Docker ingress. Request reconstruction supports Nitro adapters as well as native Requests.

Chunk uploads and ordinary API streams retain their existing protocol and size handling. Library commands additionally cap identifier arrays at 1,000 items, membership batches at 50 changes, and membership work at 10,000 file/target pairs per command. Identifier strings are bounded too. These are control-plane bounds, not file-size limits or complete denial-of-service protection.

## Dependency and runtime changes

The following records the original hardening pass. The frontend now uses Node 24 and pnpm; the Bun fallback has been removed and the security overrides are maintained in `pnpm-workspace.yaml`. See [Node/pnpm tooling](node-pnpm.md) for the current SSE transport and verification.

Direct dependencies were updated to Valibot 1.5.0 and PostCSS 8.5.28. Compatible transitive resolutions now use brace-expansion 2.1.7, js-yaml 4.3.2, Lodash 4.18.1, minimatch 5.1.9, and Nano ID 3.3.19. Four same-major overrides prevent older vulnerable transitive versions from remaining locked. No unnecessary direct runtime dependencies were added. `bun audit --json` reports an empty advisory object after these changes.

The Docker-targeted Bun runtime reproduced the existing Undici 8 startup failure documented in `authentication.md`. `eventStreamFetch.server.ts` now imports the dedicated Undici agent only when a Node SSE request needs it; Bun uses native fetch. This preserves the Node HTTP/2 isolation fix and avoids initializing incompatible Undici web globals under Bun. Separate tests cover the Bun transport and Node HTTP/2 regression. The underlying runtime incompatibility is also recorded in the [Bun issue](https://github.com/oven-sh/bun/issues/29423).

## Verification

The Caddy-based runtime results below describe the original 2026-10-02 implementation. Current Compose/proxy validation
is recorded in [Docker deployment](docker.md). Historical evidence remains unchanged.

Focused security tests cover permission/casing decisions, role-union comparison and failure handling, normalized redirects, capability redaction throughout logging, trusted/untrusted forwarding, concurrent cookie isolation, request parsing/cancellation, batch bounds, public HTTPS origins, and response policy without changing media streaming.

Production HTTP/browser checks use an isolated build, the actual backend media plugin with synthetic identity/role endpoints, Caddy 2.11.4, and Chromium. They cover 27 administration-denial cases, allowed and rejected impersonation through RPC and browser API, all API-key methods during impersonation, IP bans through both transports, standalone IP-header spoofing, session rotation, logout of both tokens, oversized RPC rejection, retained CSRF enforcement, HTML security headers, and active-document containment. HTTPS-origin checks admit the configured HTTPS origin and reject foreign origins and the wrong scheme.

The identity fixture establishes behavior at the frontend entry point; it does not establish that the deployed backend has already received its fixes.

Final checks on 2026-10-02:

| Check | Result |
| --- | --- |
| TypeScript | `bunx tsc --noEmit --incremental false` passed |
| Test suite | `bun test`: 158 passed, 5 skipped, 0 failed across 40 files |
| Production builds | Default Node output and `NITRO_PRESET=bun` output passed |
| Production HTTP/browser checks | All 12 check groups passed on both runtimes, including cookie retention after failed backup-session revocation |
| Public HTTPS origin | API/RPC acceptance and foreign-origin/wrong-scheme rejection passed on both runtimes |
| Caddy | Repository configuration validated with Caddy 2.11.4; loopback runtime checks passed |
| Dependencies | `bun audit --json`: `{}`, no reported advisories |
| Repository Biome check | Two formatting failures in unrelated/concurrent work: `src/components/SidebarTools.tsx:30` and `src/routes/_default._dashboard.admin.users.$uuid.tsx:26`; security changes pass focused checking |

The five skipped tests are the repository's optional browser scenarios. The production browser checks above were run separately. This validation does not include building the complete Docker image or testing a production backend deployment.
