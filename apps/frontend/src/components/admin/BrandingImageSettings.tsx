import { SiteLogo } from '@/components/SiteLogo';
import { Button } from '@/components/ui/Button';
import { brandingQuery, editBrandingImage } from '@/lib/branding.functions';
import { error } from '@/utils/actions';
import { type BrandingImage, brandingImages, brandingMimeTypes } from '@/utils/branding';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ImageIcon } from 'lucide-react';
import { useId } from 'react';
import { FileTrigger } from 'react-aria-components';

export function BrandingImageSettings({ image }: { readonly image: BrandingImage }) {
	const headingId = useId();
	const isLogo = image === 'logo';
	const { maxBytes, sizeLabel, formats } = brandingImages[image];
	const client = useQueryClient();
	const query = brandingQuery();
	const { data } = useQuery(query);
	const source = data?.[image];
	const update = useMutation({
		mutationFn: async (file: File | null) => {
			if (file && file.size > maxBytes) return error(`Choose an image up to ${sizeLabel}.`);
			return editBrandingImage(image, file);
		},
		onSuccess: async result => {
			if (result.ok) await client.invalidateQueries({ queryKey: query.queryKey });
		}
	});
	const message = update.isError ? `Could not update the ${image}. Please try again.` : update.data?.errors?.root;
	const uploadLabel = source ? `Replace ${image}` : `Upload ${image}`;
	const removalLabel = isLogo ? 'Restore default logo' : 'Remove background';
	const successMessage = update.variables
		? `Site ${image} updated.`
		: isLogo
			? 'Default logo restored.'
			: 'Background removed.';

	return (
		<section aria-labelledby={headingId} className="mb-5 space-y-3 border-b border-white/7 pb-5">
			<div>
				<h4 id={headingId} className="text-sm font-medium text-highlight">
					Site {image}
				</h4>
				<p className="mt-1 text-pretty text-xs leading-relaxed text-muted-foreground">
					{isLogo
						? `Shown on the homepage and in the dashboard sidebar. PNG, JPEG, or WebP up to ${sizeLabel}.`
						: `Covers the viewport across the site. PNG, JPG, JPEG, or GIF up to ${sizeLabel}.`}
				</p>
			</div>
			<div className="flex flex-wrap items-center gap-3">
				{isLogo ? (
					<div className="grid size-16 shrink-0 place-items-center rounded-lg bg-background/50 p-2 ring-1 ring-white/10">
						<SiteLogo className="size-full" />
					</div>
				) : (
					<div className="grid h-16 w-24 shrink-0 place-items-center overflow-hidden rounded-lg bg-background/50 ring-1 ring-white/10">
						{source ? (
							<img src={source} alt="" className="size-full object-cover" />
						) : (
							<ImageIcon aria-hidden className="size-5 text-muted-foreground" />
						)}
					</div>
				)}
				<div className="flex flex-wrap gap-2">
					<FileTrigger
						acceptedFileTypes={formats.map(format => brandingMimeTypes[format])}
						onSelect={files => {
							const file = files?.item(0);
							if (file) update.mutate(file);
						}}
					>
						<Button isDisabled={update.isPending} className="min-h-11">
							{update.isPending && update.variables ? 'Uploading…' : uploadLabel}
						</Button>
					</FileTrigger>
					{source && (
						<Button onPress={() => update.mutate(null)} isDisabled={update.isPending} className="min-h-11">
							{update.isPending && !update.variables ? 'Removing…' : removalLabel}
						</Button>
					)}
				</div>
			</div>
			{message && (
				<p role="alert" className="text-sm text-base-sunset-400">
					{message}
				</p>
			)}
			{update.isSuccess && update.data.ok && (
				<output className="block text-sm text-accent">{successMessage}</output>
			)}
		</section>
	);
}
