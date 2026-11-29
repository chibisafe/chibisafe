# NSFW file thumbnails

File thumbnails in the shared masonry and list views are blurred by default when the API returns `isNSFW: true`. This flag means the file belongs to an NSFW folder, so masking also applies outside that folder: Uploads, tag files, and administrative file lists use the same behavior. Both the still thumbnail and the masonry's animated video preview are blurred. Safe files, missing thumbnails, and quarantine placeholders have no reveal control.

Hovering a card or list row shows a small eye button over its thumbnail. In masonry, it sits at the top-right opposite the selection checkbox, matching its inset and responsive size. In the list, it stays centered. Keyboard focus also shows the button, and touch devices keep it visible. Pressing it reveals only that thumbnail; pressing again restores the blur. Reveal state is local to the mounted thumbnail and resets on reload or switching views. It does not open the file preview or change selection. The existing file preview still opens through the normal preview control.

Settings > Site settings includes **Blur NSFW thumbnails**, enabled by default. The `blurNSFWThumbnails` browser preference applies immediately to both views and persists across reloads. Like the other site settings, it is browser-local and is not synchronized to the account. The setting controls file thumbnails; existing collection covers, public-share acknowledgement gates, and sharing-card concealment keep their existing behavior.

## Contract and permissions

The checked-in OpenAPI contract includes optional `isNSFW` on file responses, including `GET /api/v1/files` and `POST /api/v1/search`. The frontend retains it in `FileWithFileMetadata`; it does not fetch folder memberships per file or guess membership from the current route. Missing flags are treated as unflagged. The backend remains responsible for aggregating folder membership and returning an updated flag after folder or membership changes.

This is a display preference and requires no new endpoints or permissions. It does not restrict access to media or alter quarantine behavior. The original frontend's `packages/next/src/components/Masonry.tsx` and `FileThumbnail.tsx` were inspected; the folder-membership flag and per-thumbnail reveal are additions based on the current backend contract.

Key files: `src/components/Masonries/files/FileThumbnail.tsx`, `FilesMasonry.tsx`, `FilesList.tsx`, `src/store/filesMasonry.ts`, `src/store/userSettings.ts`, and `src/components/settings/SettingsModal.tsx`.

## Verification

Regression tests cover default blurring, disabling the preference, independent reveal controls without nested buttons, unflagged files, missing thumbnails, and quarantine placeholders. TypeScript, the production build, and all 185 active tests pass (six existing opt-in browser tests are skipped). Biome passes for all changed source files; full-repository lint is blocked by an existing formatting issue in `src/components/SidebarTools.tsx`.

Collaborative browser checks against an isolated mock backend covered masonry/list reveal without selection or modal activation, keyboard toggling, immediate setting changes, persistence after reload, 44px controls, and narrow-screen overflow. These checks verify frontend behavior; live backend flag aggregation was not exercised.
