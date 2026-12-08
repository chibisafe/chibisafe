import { DialogContainer } from '@/components/DialogContainer';
import { UploadsBrowser } from '@/components/Masonries/files/UploadsBrowser';
import { CollectionActions } from '@/components/library/CollectionActions';
import { LibraryError } from '@/components/library/LibraryError';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { useViewer } from '@/hooks/useViewer';
import { galleryFileSearch } from '@/utils/gallerySearch';
import { filesQueryOptions, prepareRouteQuery, tagQueryOptions } from '@/utils/navigationQueries';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { useState } from 'react';

export const Route = createFileRoute('/_default/_dashboard/tags/$uuid')({
	loaderDeps: ({ search }) => search,
	loader: async ({ params, context, location, deps }) => {
		await Promise.all([
			prepareRouteQuery(context.queryClient, tagQueryOptions(context.viewer!.uuid, params.uuid), location.href),
			prepareRouteQuery(
				context.queryClient,
				filesQueryOptions(
					context.viewer!.uuid,
					{
						...galleryFileSearch(deps),
						scopeTagUuid: params.uuid
					},
					(deps.page ?? 1) - 1
				),
				location.href
			)
		]);
		return context.queryClient.getQueryData(tagQueryOptions(context.viewer!.uuid, params.uuid).queryKey);
	},
	head: ({ loaderData, match }) => ({
		meta: [{ title: `${loaderData?.name ?? 'Tag'} | ${match.context.siteSettings.siteName}` }]
	}),
	component: Page
});

function Page() {
	const { uuid } = Route.useParams();
	const viewer = useViewer();
	const query = useQuery(tagQueryOptions(viewer!.uuid, uuid));
	const tagData = query.data;
	useDocumentTitle(tagData?.name ?? 'Tag');

	const [settingsOpen, setSettingsOpen] = useState(false);
	return (
		<UploadsBrowser
			key={uuid}
			tagUuid={uuid}
			title={tagData?.name ?? 'Tag'}
			actions={
				query.error ? (
					<LibraryError error={query.error} retry={() => void query.refetch()} />
				) : (
					tagData && (
						<DialogContainer
							button="Settings"
							title="Tag settings"
							hasIcon={false}
							isOpen={settingsOpen}
							onOpenChange={setSettingsOpen}
							hasConfirmButton={false}
							cancelText="Close"
						>
							<CollectionActions kind="tags" uuid={uuid} name={tagData.name} />
						</DialogContainer>
					)
				)
			}
		/>
	);
}
