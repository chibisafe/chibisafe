# Tags

`/tags` now supports pagination, creation with a searchable optional parent-tag dropdown, selection, and single/bulk deletion. Selected tags can open their combined file results in `/uploads?tags=<comma-separated UUIDs>`. The nested `/tags/$uuid` route renders correctly and supports rename, deletion, paginated/searchable files, uploads/drop targets, adding existing files, and removing membership without deleting the underlying file.

## API coverage

All paths start with `/api/v1`.

| API | Frontend flow |
| --- | --- |
| `GET/POST /tags` | Browse/page and create, including parent UUIDs |
| `GET/PATCH/DELETE /tags/{uuid}` | Detail, rename/reparent, delete one |
| `POST /tags/bulk-delete` | Delete multiple selected tags |
| `GET /tags/{uuid}/files` | File browser and scoped removal picker |
| `POST /file-memberships` | Add/remove files for one or more tags; attach newly created tags |
| `POST /search` | `scopeTagUuid` for the tag page/picker; `tagUuids` for selected-tag unions; text and sorting before pagination |


The PATCH contract supports name and direct parent UUIDs. Sending an empty parent list removes all parents. Search requests are sent to the API without filtering an incomplete page locally. Tag-name list search has no current endpoint, so its unsupported search control is removed.

## Implementation and permissions

`CollectionBrowser`, `CollectionActions`, `EntityPicker`, `UploadsBrowser`, and `src/actions/library.ts` provide shared behavior. `TagCreateDialog` retains its existing server action and now refreshes library queries and pages through parent choices. Creation respects `canCreateTags`; upload controls respect `canUploadFiles`; all authorization is still enforced by the backend. Destructive dialogs retain their target and display errors. Bulk membership responses can partially fail and are not treated as blanket success.

The original product's `TagsActions.ts` and bulk actions were inspected as behavior references. The replacement uses the generated current tag API, not the legacy endpoint names.

## Verification and limits

The first-pass browser fixtures exercised tag rename, single deletion/navigation, multi-tag membership failure reporting, shared file controls, and mobile layout. TypeScript, Biome, unit tests, and production build cover the shared implementation. No authenticated mutation against the real backend was performed. Search behavior and recursive tag deletion/membership semantics still need real-backend verification; the frontend reports backend results and does not guess at recursive mutations.

Collection creation remains in the list toolbar. Selecting a card opens the shared bottom selection bar; Select all applies to the current page. Bulk actions live in its Actions menu. File memberships can also be edited directly through searchable inputs and removable pills in the preview information sheet.

## Collection dropdowns

Tag creation, bulk membership actions, file information, and the uploads tag filter use `CollectionInput`. Options load every page through `useCollectionChoices`, open on focus or the arrow button, and filter locally as you type. Selected items appear as removable chips. Collection-name search is absent because the current API does not expose it. Loading, empty results, and retryable errors remain visible. Folder/tag grids and file masonry have no enclosing raised card.

## Completion pass

Tag detail now uses one browser toolbar with Settings for management. Type/date and tag filters retain the tag scope, all six sort orders are available, and failed creation preserves the entered name/parents. See [completion pass](library-completion.md).

## Creation labels and pagination

The create dialog is titled “Create tag” and describes tags as a way to organize and find files across folders. Its parent selector has one label, “Parent tags (optional)”, with guidance that parents group tags and include descendant files when filtering. Leaving parents blank creates a standalone tag. Collection lists expose matching pagination controls above and below the grid. Desktop and narrow-screen creation layouts were checked with browser fixtures.

## Tag card settings

`TagEditDialog` adds Settings to each `/tags` card, matching folder hover/focus behavior and remaining visible on touch screens. Opening the modal loads current tag details, preselects direct parents, and lets users rename the tag or add/remove parents using the same collection dropdown as creation. The tag itself is excluded from parent choices. The backend checks ownership and rejects descendant parents that would create cycles; errors remain in the dialog with edits preserved. Saving uses the validated `tag-edit` library command and refreshes library queries, including details and parent choices. Canceling discards unsaved changes on the next open.

The current staging OpenAPI contract and local backend tag route were checked alongside the original product's `TagsActions.ts`. Parent editing follows the current API; the original actions only covered creation and deletion. No generated schema changes were needed.

Card settings and their labels respond to hover or keyboard-visible focus rather than any focus within the card. Modal focus restoration after a pointer dismissal therefore does not keep the card expanded. Touch controls remain visible, and keyboard dismissal retains a visible focused trigger. This behavior is shared by folder cards.

Folder and tag grids now share `CollectionCard`, with the same hover animation and no hover border or scale. Their covers fill the masonry column with an 8px gutter. Empty tags use compact square placeholders, and a 224px minimum height keeps settings controls and two-line labels readable. See [full-width library cards](uploads-browser.md#full-width-library-cards). Their checkbox surface and selected accent ring come from the same `SelectableCard`/`CardSelectionCheckbox` components as uploads. Stable masonry render components preserve mounted cards and hover state when toggling selection. See [shared library cards](component-library.md#shared-library-cards).
