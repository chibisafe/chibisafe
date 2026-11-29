# TanStack Start architecture

## Routes and UI

`src/routes/` uses TanStack Router file routes. `src/routeTree.gen.ts` is generated from those files. Pathless `_default` adds the navbar; `_default._dashboard` adds the sidebar and checks for a session cookie. The public `/auth/login` route is outside those layouts. Page URLs remain `/`, `/uploads`, `/folders`, `/folders/$uuid`, `/tags`, `/tags/$uuid`, `/account`, `/account/api-keys`, `/admin/settings`, `/admin/users`, `/admin/roles`, `/admin/files`, `/admin/quarantine`, `/admin/bans`, and `/admin/bans/$uuid`. Links to snippets, invites, and statistics still point to unimplemented routes.

`src/routes/__root.tsx` owns the document, metadata, providers, CSS, and scripts. Route loaders call server functions for backend reads, then pass typed results directly to the existing masonry views, forms, and tables. Route data is invalidated after successful mutations. `src/components/Providers.tsx` keeps TanStack Query for client reads, Jotai for local UI state, and React Aria navigation integrated with TanStack Router. The route tree splits page bundles.

## Backend access

`src/lib/openAPIServer.ts` creates the typed server OpenAPI client. It forwards `files.session_token` from the current Start request. `src/lib/openAPIClient.ts` uses the same origin `/api/v1/*` path with credentials. `src/routes/api.$.ts` streams requests and responses to `BASE_API_URL` in both development and production. It forwards cookies and the upload chunk headers. The proxy rejects a mismatched browser Origin and removes the frontend Origin before forwarding, since the backend rejects it on mutations. The backend remains responsible for session and role authorization.

Browser media defaults to clean same-origin `/<filename>` and `/thumbnails/<identifier>.webp` or `.webm` URLs.
`src/routes/$.ts` validates those paths and internally rewrites them to `/api/media/*` using the shared streamed proxy
in `src/lib/backendProxy.server.ts`. Legacy `/api/media/*` URLs remain available through the API route. Set
`BASE_API_URL` at runtime for server access; it is not embedded into browser media URLs. An explicit build-time
`VITE_BASE_API_URL` can select another media service. Both media URL forms receive the frontend sandbox policy.

Docker runs both processes in one container. The API listens on loopback and owns persistent storage. SQLite migrations
run before startup, then the frontend waits for API readiness and serves API, uploads, SSE, and media on port 24424. External HTTPS proxies supply the original client chain; configure
`FRONTEND_TRUST_PROXY_HOPS` for the exact topology and restrict direct ingress. See [Docker deployment](docker.md).

## Mutations and sessions

`src/actions/` exports the existing form signatures. Backend mutations wrap a TanStack Start `createServerFn({ method: 'POST' })`, call the backend, and return `ActionResult`. Form actions use Valibot for input validation. The wrapper invalidates router loader data after success. Browser chunk uploads keep their XHR progress flow in `src/utils/upload.ts`; upload completion invalidates library queries. A few preexisting admin enable/disable controls still have no backend call, so their action only refreshes the view.

Login and logout use server functions to call the backend and set or clear frontend cookies. On plain HTTP in development, login uses a host-only Lax cookie so the session works through a LAN IP. Production preserves the backend cookie attributes. Logout expires both partitioned and unpartitioned cookie forms. Auth transitions use a full document load, which clears account scoped browser caches. `_default._dashboard` redirects missing cookies to `/auth/login` and keeps the intended local return path. The backend validates the session on each API request. The navbar reads the current username through a server function.

## Build and checks

- `pnpm run dev` starts Vite on all network interfaces at port 24424 for LAN access.
- `pnpm run build` builds the client and Nitro server into `.output/`.
- `pnpm run start` runs the built Nitro server. Set `PORT` if needed.
- `pnpm exec tsc --noEmit --incremental false`, `pnpm exec biome check .`, and `pnpm test` check types, style, and focused tests.
- `src/utils/openapiSchema.ts` is generated from the backend and should not be hand edited.

The app has no application integration suite yet. A browser smoke check against the staging backend covered login, all implemented dashboard routes, client API reads, folder creation, a chunk upload, logout, and the same flow through a LAN IP. Test records were deleted afterward. File previews and other mutations still need browser verification before release.
