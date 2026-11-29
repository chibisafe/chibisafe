# Account settings

## User flow

The Account sidebar contains one Settings button. It opens a React Aria dialog over the current page, with a vertical tab list on desktop and horizontal, scrollable tabs on small screens. Escape and the close button restore focus to the trigger. The dialog is mounted once in the default layout, shared by both sidebar instances.

- Site settings stores ultrawide mode, file details, and [NSFW thumbnail blurring](nsfw-thumbnails.md) in browser preferences.
- Storage loads used bytes and quota. Unlimited and zero quotas do not render a misleading percentage.
- Password supports changing the current password through `PATCH /api/v1/users/me`, with current/new/confirmation fields and inline feedback.
- API Keys supports paginated listing, creation, name/scope/expiration/enabled editing, and confirmed deletion. An unchanged expiration is omitted from PATCH. Expiration presets are 1, 7, 30, 90, or 365 days, plus Never. New keys default to 30 days; edits default to keeping the current expiration. Permissions are always visible with Select all / Clear all, and saves always send an explicit scope array. New keys select Upload files by default. Existing inherited keys initially select every supported permission; saving converts them to an explicit selection. Effective permissions remain bounded by the backend's account permissions.
- A created key's secret is held only in component state, never query data or browser storage. Copy failures leave the selectable value visible. Navigation inside the dialog, logout, dismissal, and Escape are disabled during saving and until the user acknowledges saving the secret. Reloading the browser can still lose the secret.
- Passkeys supports adding, renaming, and confirmed removal. The API requires the user's own session and a sign-in within the last ten minutes for mutations. The panel provides a sign-in link and displays backend errors. Sign-in also offers passkey authentication.
- The modal shows “Signed in as” and the username above Log out in every section, using the layout's shared viewer identity. Long usernames truncate with a full-name tooltip. Logout reuses the existing action and displays failures without closing the modal.

`/account` redirects to `/uploads?settings=storage`; `/account/api-keys` redirects to `/uploads?settings=api-keys`. Dashboard URLs support `settings=site|storage|password|api-keys|passkeys`. Closing a deep-linked dialog removes just that search parameter.

## Registration and sessions

`/auth/register` is linked from login. It accepts `invite` and a sanitized `redirect_url` search parameter. Public instance settings determine whether an invitation is required; the backend remains authoritative for disabled registration, invalid/expired/redeemed invitations, duplicate usernames, and permissions. The form confirms the password and validates the backend's username and UTF-8 password constraints. Successful registration signs in immediately, unlike the old frontend's redirect back to login.

Password login, registration, and passkey verification share `acceptSessionCookie`, preserving the existing production cookie flags and plain-HTTP development exception. Passkey options come through the same-origin proxy; sign-in verification uses a Start server function to forward the session cookie consistently. WebAuthn options are `unknown` in OpenAPI, so Valibot validates the fields used by the current backend before passing them to SimpleWebAuthn. No generated schema edits or unchecked option casts are needed.

Passkeys require HTTPS or localhost, a supported browser, and backend `PUBLIC_ORIGIN` (or `siteUrl`) matching the frontend origin. Backend verification remains authoritative for challenges, RP ID, origin, user verification, and signature validation. The implementation follows the [SimpleWebAuthn browser API](https://simplewebauthn.dev/docs/packages/browser).

## API and files

| Operation | Endpoint |
| --- | --- |
| Identity and storage | `GET /api/v1/users/me` |
| Public registration setting | `GET /api/v1/settings` |
| Register account | `POST /api/v1/auth/register` |
| List/create API keys | `GET/POST /api/v1/users/me/api-keys` |
| Edit/delete API key | `PATCH/DELETE /api/v1/users/me/api-keys/{keyId}` |
| Passkey options/verification | `POST /api/v1/auth/passkey/{login,register}-{options,verify}` |
| List passkeys | `GET /api/v1/auth/passkey/credentials` |
| Rename/remove passkey | `PATCH/DELETE /api/v1/auth/passkey/credentials/{uuid}` |

Key files: `src/components/settings/`, `src/store/accountSettings.ts`, `src/actions/register.ts`, `src/actions/passkeyLogin.ts`, `src/components/PasskeyLoginButton.tsx`, `src/utils/account.ts`, `src/utils/passkeys.ts`, and `src/utils/sessionCookie.server.ts`.

Reference behavior was checked in the local original chibisafe checkout (`ChangePassword`, `RegisterForm`) and current backend (`apps/api/src/routes/v1/auth.ts`, `passkeys.ts`, `users/apiKeys.ts`, identity schemas, and WebAuthn configuration). The current backend website's passkey and registration screens were also inspected. API-key metadata remains preserved when editing but has no JSON editor in this UI.

The expiration dropdown uses the shared Select theme: input/card surfaces, 44px controls and options, accent focus indication, and a plain selected checkmark. File filters share these defaults instead of maintaining separate styling overrides.

Scrollable containers share the global dark scrollbar theme in `src/styles/globals.css`: a muted thumb, transparent track, standard CSS scrollbar colors, and a WebKit fallback. Native forced-colors rendering and intentionally hidden scrollbars are preserved.

Account and administration dialogs share `src/components/settings/SettingsTabPanel.tsx`. Their main panes have 32px fades at edges with hidden content: the top appears after scrolling down, and the bottom disappears at the end. Panes that fit show neither fade. Sticky, noninteractive overlays match the card surface and preserve the existing padding, native scrollbar, and React Aria tab-panel keyboard/focus behavior. Scroll and content/viewport resize updates also cover asynchronously loaded lists and responsive layouts. Opacity transitions respect reduced motion, and fades are hidden in forced-colors mode. This presentation change adds no endpoints or permissions.

Isolated Chromium checks with a mock backend covered both dialogs on desktop and mobile, top/middle/bottom scroll positions, PageDown scrolling, short panes, tab remounts, asynchronous session loading, viewport resizing, reduced motion, and forced colors. No page overflow or browser errors occurred.

## Loading and empty states

API-key and passkey lists use a shared padded panel for loading, errors, and empty states. Loading uses a skeleton with a screen-reader status and respects reduced motion. Empty states use a feature icon, title, and description within the same minimum height to avoid a vertical jump below the controls.

## Verification

- TypeScript, Biome, the production build, and 47 unit tests pass. New tests cover identity/UTF-8 constraints, expiry units and invalid values, settings search validation, and WebAuthn option parsing.
- Isolated Playwright checks with mock backend responses cover desktop/mobile layout, storage, unavailable password messaging, API-key create/edit/delete and pagination, one-time-secret Escape protection, legacy redirects, and focus restoration. The dialog has no automated axe violations or mobile page overflow.
- Chromium's virtual authenticator exercises real browser WebAuthn registration and authentication. Mock-backed checks cover passkey rename/removal, registration mismatch and invalid-invitation errors, retaining form entries after failure, registration success, logout, and HttpOnly session forwarding.
- The mock verification endpoint does not validate cryptographic responses. Deployment-origin configuration, real-device ceremonies, and live backend integration remain to be verified. No real account, API key, or passkey was created by these checks.

## Logged-in sessions

Settings includes a Sessions section, deep-linkable with `?settings=sessions`. `SessionSettings.tsx` uses the generated contract for `GET /api/v1/auth/sessions` and `DELETE /api/v1/auth/sessions/{id}` through the same-origin API proxy. The list identifies the current session and impersonated sessions, and shows user agent, IP, creation, and expiry with tabular numerals. Missing device/IP metadata has explicit fallback text.

Revocation requires confirmation and displays errors without closing the dialog. Revoking another session refreshes the list. Revoking the current session clears the query cache and navigates to sign-in. The backend owns authorization and session invalidation; no admin permissions are required to manage one's own sessions. Loading, failure/retry, and empty states reuse account settings feedback. Session lists are not retained after unmount (`gcTime: 0`). There is no bulk-revoke endpoint in this contract.

This session flow is based on the checked-in OpenAPI contract. The local original frontend has no equivalent session management screen; adding one is an intentional extension. Browser verification was unavailable in this environment.

## File details preference

Site settings includes **Show file details**, off by default and persisted in this browser as `showFileDetails` through `showFileDetailsAtom`. Enabling it immediately adds a footer beneath cards in the shared file masonry, including Uploads, folder/tag files, and All Files. The existing list view keeps its columns.

Cards show the original filename (stored filename fallback), formatted size, and upload date. Long names truncate with a full-name tooltip. Unknown size and uploader data have explicit fallback text. Details use tabular numerals, clipped rounded card surfaces, theme shadows, and neutral image outlines. Selection remains on the media area with a visible card ring; uploader controls are separate targets.

Uploader attribution is shown in All Files, or when `isOwner` is explicitly false. Unknown ownership does not reveal attribution by default. The frontend retains the optional typed `user` summary from file responses. It never infers the current user as an uploader when metadata is missing.

In All Files, uploader links open `/admin/files?userUuid=<uuid>` and load that user’s files through `POST /api/v1/search` with uploader scope, with a Clear uploader filter action. Elsewhere the uploader name opens a small dialog showing only username and join date from the summary already delivered with the file. It makes no privileged user request and does not display ban state or internal account data. Missing summaries display Uploader unavailable without a link.

Key files: `src/store/userSettings.ts`, `src/store/filesMasonry.ts`, `src/components/settings/SettingsModal.tsx`, `src/components/Masonries/files/FilesMasonry.tsx`, and `src/components/Masonries/files/FileCardDetails.tsx`. This is a display preference; it does not change file or user permissions.

Masonry selection checkboxes stay mounted and fade/scale on hover or keyboard focus over 150 ms. Touch and active-selection controls remain visible. Detailed card footers change background over the same 150 ms instead of scaling the image; reduced-motion preferences disable both transitions.

With file details off, masonry tiles replace the previous hover scale and outline with a 4% white overlay that fades in over 150 ms on hover or keyboard focus. Reduced-motion preferences disable the fade. The overlay does not intercept pointer events. With file details on, the existing footer highlight remains the hover treatment and no media overlay is rendered. Selected-file outlines and rings, checkbox reveal, and video previews remain. This presentation change uses no new endpoints or permissions.

Files without a media thumbnail show their original filename in the masonry placeholder, falling back to the stored filename when metadata is unavailable. Names wrap within the tile and clamp to three lines, with the full name available through the title tooltip. Preview and selection labels use the same display name. This applies with file details both on and off.

## Password changes

The Password section (`?settings=password`) sends only `oldPassword` and `newPassword` to `PATCH /api/v1/users/me`. Confirmation stays in the frontend. It reuses the shared new-password validation: at least 12 characters, at most 72 UTF-8 bytes, and matching confirmation. Passwords are not trimmed. Current passwords only need to be present, preserving compatibility with older password rules.

`PasswordSettings.tsx` uses the existing revealable text fields, password-manager autocomplete hints, a disabled pending submit button, inline errors, and success feedback. Requests cannot be submitted twice while pending. Success clears the inputs and invalidates account/session and current-user queries. Passwords remain in the form/request flow and are never stored in query data or browser storage. Backend authorization, wrong-current-password, conflict, and rate-limit errors are surfaced. The contract does not specify session revocation behavior, so the frontend does not claim or force a logout.

The updated generated schema advertises this endpoint; the sibling backend checkout's current `users/me.ts` still contains only GET. Implementation follows the updated contract without editing generated types. Focused mocked-client tests verify the exact payload, validation boundaries, and backend/network errors. No real account password was changed during verification.

## Impersonated account restrictions

Passkeys, Password, and API Keys use the same `OwnAccountRequired` panel while impersonating: “Sign in with your own account to …”. Their child forms and queries never mount, so the UI does not discover this restriction through failed requests or retries. Unknown viewer identity also fails closed. The viewer comes from the default layout's server-loaded identity and is shared with admin navigation and the impersonation banner.

Passkey restrictions are confirmed by the inspected local backend; the project owner confirmed that the deployed backend also blocks password changes and API-key management during impersonation. The local checkout predates those deployed restrictions. Ordinary sessions retain the existing forms, including passkeys' recent-authentication requirement.

Regression tests render each restricted panel with an impersonated viewer and verify that its child never mounts. Permission tests cover ordinary users, impersonated users, custom management roles, and direct admin links.

The menu order is Site settings, Storage, Password, API Keys, Passkeys, then Sessions. Site settings remains the default, and Sessions keeps its existing deep link.
