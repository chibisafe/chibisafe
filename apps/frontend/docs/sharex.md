# ShareX configuration

The sidebar Tools section uses compact text links with small external-link icons for Extension and iOS shortcut. ShareX config is a button with a download icon. It opens a dialog for an existing API key and downloads `<frontend-hostname>.sxcu` as a local Blob. The key is cleared when the dialog closes; it is not stored in browser storage or sent to the API by this flow. Manage API keys opens `/uploads?settings=api-keys`.

The original generator in `../chibisafe/packages/next/src/components/DashboardSidebar.tsx` was checked against the current backend upload route, upload schema, authentication middleware, and users/me response. The current backend returns `apiKey: null` for users/me and reveals newly created keys only once, so the old automatic export from the current user's API key cannot be retained. Paste a saved key with `canUploadFiles` permission. Creating keys stays in the existing account settings flow.

The generated configuration posts one multipart `file` to the frontend's `/api/v1/upload` proxy using `x-api-key`. It builds the result URL from the configured browser media base (`VITE_BASE_API_URL`, defaulting to clean same-origin URLs) and `{json:filename}`, matching existing upload links. The response does not provide `url` or `thumb`, so no thumbnail expression is generated. The generated OpenAPI contract currently describes the multipart body as JSON; the backend route explicitly consumes multipart parts. No schema edits were made.

Key validity, expiry, and effective upload permissions are checked by the backend when ShareX uploads. Export itself does not validate the key or create credentials. The config contains the entered key, as required by ShareX. No new API endpoint or permission is introduced.

Key files:

- `src/components/SidebarTools.tsx`: compact tool links and key-entry dialog.
- `src/utils/sharex.ts`: config serialization and Blob download with object URL cleanup.
- `src/utils/sharex.test.ts`: upload contract, result URL, empty-key rejection, and JSON escaping checks.

Actual uploading through the Windows ShareX application has not been tested in this environment.

Validation: focused config tests, TypeScript, Biome, and production build pass. Local Chromium verified external icons, required-key feedback, downloaded filename and JSON content, key clearing on reopen, Escape dismissal, and no mobile document overflow or page errors.
