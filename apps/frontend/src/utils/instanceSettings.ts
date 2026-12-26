import type { components, paths } from '@/utils/openapiSchema';
import { quotaBytes } from '@/utils/storageQuota';

type SettingKey = keyof components['schemas']['Settings'];
type SettingDetails = { label: string; description: string; min?: number; max?: number };
export const instanceSettingDetails: Record<SettingKey | 'storeThumbnails', SettingDetails> = {
	siteName: {
		label: 'Site name',
		description: 'The name shown on your homepage, in link previews, and in connected apps.'
	},
	siteUrl: {
		label: 'Site URL',
		description: 'Public address used for passkey sign-in. The server PUBLIC_ORIGIN setting takes precedence.'
	},
	useMinimalHomepage: {
		label: 'Minimal homepage',
		description: 'Keep the header and footer, with a centered uploader for visitors who can upload.'
	},
	masonryColumnCount: {
		label: 'Masonry columns',
		description: 'Maximum columns in masonry views. Narrow screens use fewer columns.',
		min: 1,
		max: 12
	},
	registrationEnabled: {
		label: 'Open registration',
		description: 'Let people create accounts without an invitation. Invitations still work when this is off.'
	},
	anonymousUploadsEnabled: {
		label: 'Uploads without sign-in',
		description: 'Let guests upload files from the homepage or through the API.'
	},
	defaultUserStorageQuota: {
		label: 'Default user quota',
		description:
			'Storage limit assigned when the default user role is first created. Existing roles do not change. Zero allows no storage.'
	},
	thumbnailGenerationEnabled: {
		label: 'Thumbnail generation',
		description: 'Create thumbnails for uploaded images and videos. Also allows manual thumbnail regeneration.'
	},
	storeThumbnails: {
		label: 'Store thumbnails in S3',
		description:
			'Applies to new and regenerated thumbnails. Existing thumbnails stay where they are until regenerated.'
	},
	secret: {
		label: 'Signing secret',
		description:
			'Reserved for backend token signing. The current API does not use this setting for sign-in or account sessions.'
	},
	uploadMaxSize: { label: 'Maximum upload size', description: 'Largest allowed size for each uploaded file.' },
	uploadDisallowedFileExtensions: {
		label: 'Blocked file extensions',
		description:
			'Reject uploads with these extensions. Separate extensions with commas, without leading dots. For archive.tar.gz, use gz. Leave empty to allow all extensions.'
	},
	uploadDisallowNoFileExtension: {
		label: 'Block files without an extension',
		description: 'Reject uploads whose filenames have no extension, such as README.'
	},
	zippingEnabled: {
		label: 'ZIP downloads',
		description:
			'Allow downloading folders as ZIP archives. Turning this off also disables ZIP downloads from public shares.'
	},
	publicZipDownloadsEnabled: {
		label: 'Public ZIP downloads',
		description:
			'Allow ZIP downloads from shared folders without signing in. ZIP downloads and the share’s own ZIP option must also be enabled.'
	},
	fileIdentifierLength: {
		label: 'File identifier length',
		description:
			'Random characters in new file URLs (default 26). Shorter URLs are easier to guess. Existing URLs stay the same.',
		min: 6,
		max: 64
	},
	folderIdentifierLength: {
		label: 'Folder share identifier length',
		description:
			'Random characters in new folder share links (default 26). Shorter links are easier to guess. Existing links stay the same.',
		min: 6,
		max: 64
	},
	postProcessingConcurrency: {
		label: 'Post-processing concurrency',
		description: 'Number of files processed at once after a bulk upload. Higher values use more CPU and memory.',
		min: 1,
		max: 64
	}
};

type SettingsPatch = paths['/api/v1/settings']['patch']['requestBody']['content']['application/json'];
export function settingsPayload(form: FormData): SettingsPatch {
	const text = (name: string) => String(form.get(name) ?? '');
	const number = (name: string) => {
		const raw = text(name);
		const value = Number(raw);
		if (!raw.trim() || !Number.isSafeInteger(value)) throw new Error(`${name} must be a whole number.`);
		return { value };
	};
	const boolean = (name: string) => ({ value: form.has(name) });
	const size = (name: string, allowUnlimited: boolean) => {
		if (allowUnlimited && form.has(`${name}Unlimited`)) return { value: -1 };
		const unit = text(`${name}Unit`);
		if (unit !== 'MB' && unit !== 'GB' && unit !== 'TB') throw new Error('Choose a valid storage unit.');
		const value = quotaBytes(text(`${name}Amount`), unit, false);
		if (!allowUnlimited && value <= 0) throw new Error('Maximum upload size must be greater than zero.');
		return { value };
	};
	return {
		siteName: { value: text('siteName') },
		siteUrl: { value: text('siteUrl') },
		useMinimalHomepage: boolean('useMinimalHomepage'),
		...(form.has('masonryColumnCount') ? { masonryColumnCount: number('masonryColumnCount') } : {}),
		secret: { value: text('secret') },
		registrationEnabled: boolean('registrationEnabled'),
		anonymousUploadsEnabled: boolean('anonymousUploadsEnabled'),
		thumbnailGenerationEnabled: boolean('thumbnailGenerationEnabled'),
		uploadDisallowNoFileExtension: boolean('uploadDisallowNoFileExtension'),
		zippingEnabled: boolean('zippingEnabled'),
		publicZipDownloadsEnabled: boolean('publicZipDownloadsEnabled'),
		defaultUserStorageQuota: size('defaultUserStorageQuota', true),
		uploadMaxSize: size('uploadMaxSize', false),
		fileIdentifierLength: number('fileIdentifierLength'),
		folderIdentifierLength: number('folderIdentifierLength'),
		postProcessingConcurrency: number('postProcessingConcurrency'),
		uploadDisallowedFileExtensions: {
			value: text('uploadDisallowedFileExtensions')
				.split(',')
				.map(value => value.trim())
				.filter(Boolean)
		}
	};
}
