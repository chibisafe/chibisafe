import { uuidNameSchema } from '@/schemas/common.ts';
import { sourceMetadataSchema } from '@/schemas/source.ts';
import { dateTimeSchema, strictObject, z } from '@/schemas/zod.ts';

export const roleSummarySchema = uuidNameSchema.meta({
	id: 'RoleSummary',
	description: 'Role summary',
});

export const permissionsSchema = strictObject({
	canUploadFiles: z.boolean().meta({ description: 'Whether the user can upload files' }),
	canCreateFolders: z.boolean().meta({ description: 'Whether the user can create folders' }),
	canCreateFolderLinks: z.boolean().meta({ description: 'Whether the user can create new folder links' }),
	canCreateTags: z.boolean().meta({ description: 'Whether the user can create tags' }),
	canManageFiles: z.boolean().meta({ description: 'Whether the user can manage files' }),
	canManageFolders: z.boolean().meta({ description: 'Whether the user can manage folders' }),
	canManageTags: z.boolean().meta({ description: 'Whether the user can manage tags' }),
	canManageSettings: z.boolean().meta({ description: 'Whether the user can manage settings' }),
	canManageRoles: z.boolean().meta({ description: 'Whether the user can manage roles' }),
	canManageUsers: z.boolean().meta({ description: 'Whether the user can manage users' }),
	canManageIPBans: z.boolean().meta({ description: 'Whether the user can manage IP bans' }),
}).meta({
	id: 'Permissions',
	description: 'Permissions',
});

export const userSummarySchema = strictObject({
	uuid: z.string().meta({ description: 'UUID of the user' }),
	username: z.string().meta({ description: 'Username of the user' }),
	banned: z.boolean().meta({ description: 'Whether the user is banned' }),
	createdAt: dateTimeSchema.meta({ description: 'Date the user was created' }),
	updatedAt: dateTimeSchema.meta({ description: 'Date the user was updated' }),
}).meta({
	id: 'UserSummary',
	description: 'User summary',
});

export const userReferenceSchema = strictObject({
	uuid: z.string().meta({ description: 'UUID of the user' }),
	username: z.string().meta({ description: 'Username of the user' }),
}).meta({
	id: 'UserReference',
	description: 'User reference',
});

export const fileSummarySchema = strictObject({
	uuid: z.string().meta({ description: 'UUID of the file' }),
	identifier: z.string().meta({ description: 'Identifier of the file' }),
	filename: z.string().meta({ description: 'Filename of the file' }),
	createdAt: dateTimeSchema.meta({ description: 'Date the file was created' }),
}).meta({
	id: 'FileSummary',
	description: 'File summary',
});

export const processingStatusSchema = z.enum(['unknown', 'pending', 'completed', 'failed', 'skipped']);

export const fileMetadataSchema = strictObject({
	uuid: z.string().meta({ description: 'UUID of the file metadata' }),
	originalFilename: z.string().meta({ description: 'Original filename of the file' }),
	...sourceMetadataSchema.shape,
	mimeType: z.string().nullable().meta({ description: 'MIME type of the file' }),
	size: z.number().meta({ description: 'Size of the file in bytes' }),
	originalWidth: z.number().nullable().meta({ description: 'Width of the file in pixels' }),
	originalHeight: z.number().nullable().meta({ description: 'Height of the file in pixels' }),
	thumbnailWidth: z.number().nullable().meta({ description: 'Width of the thumbnail in pixels' }),
	thumbnailHeight: z.number().nullable().meta({ description: 'Height of the thumbnail in pixels' }),
	processingStatus: processingStatusSchema.meta({
		description: 'Persisted preview processing outcome; unknown for files predating tracking',
	}),
	hash: z.string().nullable().meta({ description: 'Hash of the file' }),
	ip: z.string().nullable().meta({ description: 'IP address of the uploader' }),
}).meta({
	id: 'FileMetadata',
	description: 'File metadata',
});

export const fileExifMetadataSchema = strictObject({
	uuid: z.string().meta({ description: 'UUID of the file exif metadata' }),
	make: z.string().nullable().meta({ description: 'Make of the camera' }),
	orientation: z.number().nullable().meta({ description: 'Orientation of the file' }),
	model: z.string().nullable().meta({ description: 'Model of the camera' }),
	exposureTime: z.string().nullable().meta({ description: 'Exposure time of the camera' }),
	fNumber: z.number().nullable().meta({ description: 'F number of the camera' }),
	exposureProgram: z.string().nullable().meta({ description: 'Exposure program of the camera' }),
	iso: z.number().nullable().meta({ description: 'ISO of the camera' }),
	shutterSpeed: z.string().nullable().meta({ description: 'Shutter speed of the camera' }),
	aperture: z.number().nullable().meta({ description: 'Aperture of the camera' }),
	flash: z.string().nullable().meta({ description: 'Flash of the camera' }),
	focalLength: z.string().nullable().meta({ description: 'Focal length of the camera' }),
	focalLength35mm: z.string().nullable().meta({ description: 'Focal length of the camera in 35mm' }),
	exposureMode: z.string().nullable().meta({ description: 'Exposure mode of the camera' }),
	whiteBalance: z.string().nullable().meta({ description: 'White balance of the camera' }),
	lensInfo: z.string().nullable().meta({ description: 'Lens info of the camera' }),
	lensModel: z.string().nullable().meta({ description: 'Lens model of the camera' }),
	megapixels: z.number().nullable().meta({ description: 'Megapixels of the camera' }),
	fov: z.string().nullable().meta({ description: 'Field of view of the camera' }),
}).meta({
	id: 'FileExifMetadata',
	description: 'File exif metadata',
});

export const quarantineFileSchema = fileSummarySchema
	.extend({
		reason: z.string().nullable().meta({ description: 'Reason for quarantine' }),
	})
	.meta({
		id: 'QuarantineFile',
		description: 'Quarantined file',
	});

export const coverImageSchema = fileSummarySchema
	.extend({
		isNSFW: z.boolean().optional(),
		fileMetadata: fileMetadataSchema.nullable(),
		thumbnailVersion: z.string().nullable().meta({ description: 'Version token for thumbnail cache busting' }),
	})
	.meta({
		id: 'CoverImage',
		description: 'Cover image',
	});

export const folderSummarySchema = strictObject({
	uuid: z.string().meta({ description: 'UUID of the folder' }),
	name: z.string().meta({ description: 'Name of the folder' }),
	description: z.string().nullable().meta({ description: 'Description of the folder' }),
	isNSFW: z.boolean().meta({ description: 'Whether the folder is NSFW' }),
	createdAt: dateTimeSchema.meta({ description: 'Date the folder was created' }),
	updatedAt: dateTimeSchema.meta({ description: 'Date the folder was last updated' }),
}).meta({
	id: 'Folder',
	description: 'Folder',
});

export const collaboratorSchema = strictObject({
	user: userReferenceSchema.nullable().meta({ description: 'User' }),
	createdAt: dateTimeSchema.meta({ description: 'Date the collaborator was added' }),
	updatedAt: dateTimeSchema.meta({ description: 'Date the collaborator was last updated' }),
}).meta({
	id: 'Collaborator',
	description: 'Collaborator',
});

export const shareSchema = strictObject({
	uuid: z.string().meta({ description: 'UUID of the share' }),
	identifier: z.string().meta({ description: 'Identifier of the share' }),
	allowZipDownload: z
		.boolean()
		.meta({ description: 'Whether this link permits ZIP downloads when enabled by the library' }),
	expiresAt: dateTimeSchema.nullable().meta({ description: 'Date the share expires' }),
	createdAt: dateTimeSchema.meta({ description: 'Date the share was created' }),
	updatedAt: dateTimeSchema.meta({ description: 'Date the share was last updated' }),
}).meta({
	id: 'FolderShare',
	description: 'Folder share',
});

export const tagSummarySchema = strictObject({
	uuid: z.string().meta({ description: 'UUID of the tag' }),
	name: z.string().meta({ description: 'Name of the tag' }),
	createdAt: dateTimeSchema.meta({ description: 'Date the tag was created' }),
	updatedAt: dateTimeSchema.meta({ description: 'Date the tag was last updated' }),
}).meta({
	id: 'Tag',
	description: 'Tag',
});

export const ipBanSummarySchema = strictObject({
	uuid: z.string().meta({ description: 'UUID of the IP ban' }),
	ip: z.string().meta({ description: 'IP address' }),
	reason: z.string().nullable().meta({ description: 'Reason for the IP ban' }),
	createdAt: dateTimeSchema.meta({ description: 'Timestamp of when the IP ban was created' }),
	updatedAt: dateTimeSchema.meta({ description: 'Timestamp of when the IP ban was last updated' }),
}).meta({
	id: 'IpBan',
	description: 'IP Ban',
});

export const inviteSummarySchema = strictObject({
	uuid: z.string().meta({ description: 'UUID of the invite' }),
	redeemedAt: dateTimeSchema.nullable().meta({ description: 'When the invite was redeemed' }),
	revokedAt: dateTimeSchema.nullable().meta({ description: 'When the invite was revoked' }),
	expiresAt: dateTimeSchema.nullable().meta({ description: 'Timestamp of when the invite expires' }),
	createdAt: dateTimeSchema.meta({ description: 'Timestamp of when the invite was created' }),
	updatedAt: dateTimeSchema.meta({ description: 'Timestamp of when the invite was last updated' }),
}).meta({
	id: 'Invite',
	description: 'Invite',
});
