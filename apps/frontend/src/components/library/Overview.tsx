import { FilesMasonryModal } from '@/components/Masonries/files/FilesMasonryModal';
import { UploadFilesButton } from '@/components/UploadFilesButton';
import { CollectionDropzone } from '@/components/library/CollectionDropzone';
import { LibraryError } from '@/components/library/LibraryError';
import { LibrarySkeleton } from '@/components/library/LibrarySkeleton';
import { Button } from '@/components/ui/Button';
import { Link } from '@/components/ui/Link';
import { useViewer } from '@/hooks/useViewer';
import { fileMasonryModalItemAtom, fileMasonryModalItemsAtom } from '@/store/filesMasonry';
import { formatBytes } from '@/utils/file';
import { getFileDisplayName } from '@/utils/filesBrowser';
import { overviewQueryOptions } from '@/utils/navigationQueries';
import type { components } from '@/utils/openapiSchema';
import { useQuery } from '@tanstack/react-query';
import { useSetAtom } from 'jotai';
import { ArrowRight, EyeOff, File, Folder, ShieldAlert, Tags } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';

function Thumbnail({
	file,
	hidden = false,
	fallback
}: {
	file:
		| (Pick<components['schemas']['CoverImage'], 'identifier' | 'thumbnailVersion'> & {
				fileMetadata: Pick<components['schemas']['FileMetadata'], 'thumbnailWidth' | 'thumbnailHeight'> | null;
		  })
		| null;
	hidden?: boolean;
	fallback: ReactNode;
}) {
	const [failedSource, setFailedSource] = useState<string>();
	const source = file
		? `${import.meta.env.VITE_BASE_API_URL}/thumbnails/${file.identifier}.webp?v=${encodeURIComponent(file.thumbnailVersion ?? '')}`
		: undefined;
	return !hidden &&
		file?.fileMetadata?.thumbnailWidth &&
		file.fileMetadata.thumbnailHeight &&
		source !== failedSource ? (
		<img
			src={source}
			alt=""
			loading="lazy"
			className="size-full object-cover outline-1 -outline-offset-1 outline-white/10"
			onError={() => setFailedSource(source)}
		/>
	) : (
		fallback
	);
}

function Section({ title, href, children }: { title: string; href: string; children: ReactNode }) {
	return (
		<section aria-label={title} className="space-y-4">
			<div className="flex items-center justify-between gap-4">
				<h2 className="text-lg font-semibold text-highlight">{title}</h2>
				<Link
					href={href}
					variant="unset"
					className="flex min-h-11 items-center gap-2 text-sm text-default hover:text-highlight"
				>
					View all <span className="sr-only">{title.toLowerCase()}</span>
					<ArrowRight aria-hidden className="size-4" />
				</Link>
			</div>
			{children}
		</section>
	);
}

export function Overview() {
	const viewer = useViewer();
	const setModal = useSetAtom(fileMasonryModalItemAtom);
	const setModalItems = useSetAtom(fileMasonryModalItemsAtom);
	const query = useQuery(overviewQueryOptions(viewer!.uuid));
	const { files, folders, tags } = query.data ?? {};
	useEffect(() => {
		setModalItems(files?.results ?? null);
		setModal(current => {
			if (!current) return null;
			const index =
				files?.results.findIndex(file => file.uuid === current.data.uuid && !file.quarantineFile) ?? -1;
			return !files || index < 0 ? null : { data: files.results[index], index };
		});
	}, [files, setModal, setModalItems]);
	useEffect(
		() => () => {
			setModal(null);
			setModalItems(null);
		},
		[setModal, setModalItems]
	);

	return (
		<CollectionDropzone page name="your library" destination={{}}>
			<main className="w-full space-y-8 py-5 lg:py-8">
				<header className="flex items-center justify-between gap-4 border-b border-white/10 pb-7">
					<div>
						<p className="mb-2 text-xs font-semibold uppercase tracking-widest text-accent">Overview</p>
						<h1 className="text-balance text-3xl font-semibold tracking-tight sm:text-4xl">Your library</h1>
						<p className="mt-3 text-sm text-default tabular-nums">
							{!files || !folders || !tags ? (
								query.isPending ? (
									'Loading your library…'
								) : (
									'Library unavailable'
								)
							) : (
								<>
									{files.count} {files.count === 1 ? 'file' : 'files'} · {folders.count}{' '}
									{folders.count === 1 ? 'folder' : 'folders'} · {tags.count}{' '}
									{tags.count === 1 ? 'tag' : 'tags'}
								</>
							)}
						</p>
					</div>
					{viewer?.permissions.canUploadFiles && <UploadFilesButton />}
				</header>
				<LibraryError error={query.error} retry={() => void query.refetch()} />
				{!files || !folders || !tags ? (
					query.isPending ? (
						<LibrarySkeleton kind="files" />
					) : null
				) : (
					<>
						<Section title="Recent files" href="/uploads">
							{files.results.length ? (
								<ul className="card divide-y divide-white/5 overflow-hidden">
									{files.results.map((file, index) => (
										<li key={file.uuid}>
											<Button
												static
												variant="unset"
												isDisabled={Boolean(file.quarantineFile)}
												onPress={() => setModal({ data: file, index })}
												aria-label={`Preview ${getFileDisplayName(file)}`}
												className="flex h-auto w-full justify-start gap-3 rounded-none px-4 py-3 text-left hover:bg-white/5 sm:gap-4"
											>
												<span className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-input">
													<Thumbnail
														file={file}
														hidden={Boolean(file.quarantineFile) || file.isNSFW}
														fallback={
															file.quarantineFile ? (
																<ShieldAlert
																	aria-hidden
																	className="size-5 text-default"
																/>
															) : (
																<File aria-hidden className="size-5 text-default" />
															)
														}
													/>
												</span>
												<span className="min-w-0 flex-1">
													<span className="block truncate text-sm">
														{getFileDisplayName(file)}
													</span>
													{file.quarantineFile && (
														<span className="block text-xs text-default">Quarantined</span>
													)}
													<span className="mt-1 block text-xs text-default tabular-nums sm:hidden">
														{file.fileMetadata
															? formatBytes(file.fileMetadata.size)
															: 'Processing'}
													</span>
												</span>
												<span className="hidden shrink-0 text-xs text-default tabular-nums sm:block">
													{file.fileMetadata
														? formatBytes(file.fileMetadata.size)
														: 'Processing'}
												</span>
												<time
													dateTime={file.createdAt}
													className="hidden shrink-0 text-xs text-default tabular-nums md:block"
												>
													{file.createdAt.slice(0, 10)}
												</time>
												<ArrowRight aria-hidden className="size-4 shrink-0 text-default" />
											</Button>
										</li>
									))}
								</ul>
							) : (
								<div className="card px-6 py-12 text-center">
									<File aria-hidden className="mx-auto mb-4 size-8 text-default" />
									<h3 className="font-semibold">A home for your first file</h3>
									<p className="mt-2 text-sm text-default">
										{viewer?.permissions.canUploadFiles
											? 'Upload a file or drop it here to start your library.'
											: 'Files added to your library will appear here.'}
									</p>
								</div>
							)}
						</Section>
						{(['folders', 'tags'] as const).map(kind => {
							const collection = kind === 'folders' ? folders : tags;
							const Icon = kind === 'folders' ? Folder : Tags;
							return (
								<Section key={kind} title={kind === 'folders' ? 'Folders' : 'Tags'} href={`/${kind}`}>
									{collection.results.length ? (
										<div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
											{collection.results.map(item => {
												const hidden =
													('isNSFW' in item && item.isNSFW) ||
													Boolean(item.coverImage?.isNSFW);
												return (
													<Link
														key={item.uuid}
														href={`/${kind}/${item.uuid}`}
														variant="unset"
														className="card group block overflow-hidden rounded-xl transition-colors hover:bg-white/5"
													>
														<div className="flex h-36 items-center justify-center bg-input">
															<Thumbnail
																file={item.coverImage}
																hidden={hidden}
																fallback={
																	hidden ? (
																		<EyeOff
																			aria-hidden
																			className="size-8 text-default"
																		/>
																	) : (
																		<Icon
																			aria-hidden
																			className="size-9 text-accent/60"
																		/>
																	)
																}
															/>
														</div>
														<div className="p-4">
															<div className="flex items-center gap-2">
																<h3 className="min-w-0 flex-1 truncate text-sm font-semibold">
																	{item.name}
																</h3>
																{hidden && (
																	<span className="text-xs text-default">NSFW</span>
																)}
																<Icon
																	aria-hidden
																	className="size-4 shrink-0 text-default"
																/>
															</div>
															<p className="mt-2 text-xs text-default tabular-nums">
																{item.filesCount}{' '}
																{item.filesCount === 1 ? 'file' : 'files'}
															</p>
														</div>
													</Link>
												);
											})}
										</div>
									) : (
										<div className="card flex items-center gap-4 p-6">
											<Icon aria-hidden className="size-7 shrink-0 text-default" />
											<p className="text-sm text-default">
												No {kind} yet.{' '}
												{kind === 'folders'
													? 'Keep related files together in folders.'
													: 'Make files easier to find with tags.'}
											</p>
										</div>
									)}
								</Section>
							);
						})}
					</>
				)}
			</main>
			<FilesMasonryModal />
		</CollectionDropzone>
	);
}
