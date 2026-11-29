import { UploadsHeader } from '@/components/Masonries/files/UploadsHeader';
import { Panel } from '@/components/Panel';
import { Skeleton } from '@/components/Skeleton';

const rows = ['first', 'second', 'third'];

export function LibrarySkeleton({ kind }: { readonly kind: 'files' | 'folders' | 'tags' }) {
	return (
		<output className="flex h-80 min-w-0 items-center justify-center rounded-lg bg-card px-6">
			<span className="sr-only">Loading {kind}…</span>
			<div aria-hidden="true" className="w-full max-w-xs space-y-5">
				{rows.map(row => (
					<div key={row} className="flex items-center gap-4">
						<Skeleton className="size-10 shrink-0" />
						<div className="flex-1 space-y-2">
							<Skeleton className="h-3 w-3/4" />
							<Skeleton className="h-2 w-1/2" />
						</div>
					</div>
				))}
			</div>
		</output>
	);
}

export function UploadsPending() {
	return (
		<>
			<UploadsHeader />
			<Panel>
				<div aria-hidden="true" className="flex gap-3">
					<Skeleton className="h-10 flex-1" />
					<Skeleton className="h-10 w-20" />
					<Skeleton className="hidden h-10 w-24 sm:block" />
				</div>
			</Panel>
			<div className="min-w-0">
				<div aria-hidden="true" className="flex h-16 items-center justify-end pl-4">
					<Skeleton className="h-9 w-36" />
				</div>
				<LibrarySkeleton kind="files" />
			</div>
		</>
	);
}
