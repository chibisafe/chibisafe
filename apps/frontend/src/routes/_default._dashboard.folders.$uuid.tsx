import { DialogContainer } from '@/components/DialogContainer';
import { UploadsBrowser } from '@/components/Masonries/files/UploadsBrowser';
import { FolderEditDialog } from '@/components/dialogs/folders/FolderEditDialog';
import { FolderManagement } from '@/components/library/FolderManagement';
import { LibraryError } from '@/components/library/LibraryError';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { useViewer } from '@/hooks/useViewer';
import { galleryFileSearch } from '@/utils/gallerySearch';
import { filesQueryOptions, folderQueryOptions, prepareRouteQuery } from '@/utils/navigationQueries';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { useState } from 'react';

export const Route = createFileRoute('/_default/_dashboard/folders/$uuid')({
	loaderDeps: ({ search }) => search,
	loader: async ({ params, context, location, deps }) => {
		await Promise.all([
			prepareRouteQuery(
				context.queryClient,
				folderQueryOptions(context.viewer!.uuid, params.uuid),
				location.href
			),
			prepareRouteQuery(
				context.queryClient,
				filesQueryOptions(
					context.viewer!.uuid,
					{
						...galleryFileSearch(deps, params.uuid),
						folderUuid: params.uuid
					},
					(deps.page ?? 1) - 1
				),
				location.href
			)
		]);
		return context.queryClient.getQueryData(folderQueryOptions(context.viewer!.uuid, params.uuid).queryKey);
	},
	head: ({ loaderData, match }) => ({
		meta: [{ title: `${loaderData?.name ?? 'Folder'} | ${match.context.siteSettings.siteName}` }]
	}),
	component: Page
});

function Page() {
	const { uuid } = Route.useParams();
	const viewer = useViewer();
	const query = useQuery(folderQueryOptions(viewer!.uuid, uuid));
	const folderData = query.data;
	useDocumentTitle(folderData?.name ?? 'Folder');

	const [settingsOpen, setSettingsOpen] = useState(false);
	return (
		<UploadsBrowser
			key={uuid}
			folderUuid={uuid}
			title={folderData?.name ?? 'Folder'}
			actions={
				query.error ? (
					<LibraryError error={query.error} retry={() => void query.refetch()} />
				) : !folderData ? null : folderData.isOwner ? (
					<FolderEditDialog data={folderData} inline />
				) : (
					<DialogContainer
						button="Settings"
						title="Folder settings"
						hasIcon={false}
						isOpen={settingsOpen}
						onOpenChange={setSettingsOpen}
						hasConfirmButton={false}
						cancelText="Close"
					>
						<FolderManagement uuid={uuid} isOwner={false} />
					</DialogContainer>
				)
			}
		/>
	);
}
