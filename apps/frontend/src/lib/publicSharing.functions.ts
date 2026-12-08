import { loadPublicFolder } from '@/lib/publicSharing.server';
import { publicRequest } from '@/utils/publicRequest.server';
import { createServerFn } from '@tanstack/react-start';
import { getRequest } from '@tanstack/react-start/server';
import * as v from 'valibot';

// Canonical URLs use the public deployment origin.
export const getPublicOrigin = createServerFn().handler(() => new URL(publicRequest(getRequest()).url).origin);

export const getPublicFolder = createServerFn()
	.validator(v.pipe(v.string(), v.minLength(1), v.maxLength(128), v.regex(/^[A-Za-z0-9_-]+$/)))
	.handler(({ data: shareIdentifier }) => loadPublicFolder(shareIdentifier));
