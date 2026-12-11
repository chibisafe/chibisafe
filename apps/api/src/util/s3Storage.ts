import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import {
	AbortMultipartUploadCommand,
	CompleteMultipartUploadCommand,
	type CompletedPart,
	CreateMultipartUploadCommand,
	DeleteObjectsCommand,
	GetObjectCommand,
	HeadObjectCommand,
	paginateListParts,
	S3Client,
	S3ServiceException,
	UploadPartCommand,
} from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { s3ObjectKeyPattern, type UploadStorageConfiguration } from '@/schemas/uploadStorage.ts';
import { getUploadStorageSettings } from '@/util/uploadStorageSettings.ts';

let runtime: { settings: NonNullable<UploadStorageConfiguration['s3']>; client: S3Client } | undefined;

export function isS3Path(path: string) {
	return path.startsWith('s3/');
}

export function isValidS3Path(path: string) {
	return isS3Path(path) && s3ObjectKeyPattern.test(path.slice('s3/'.length));
}

function getObjectKey(path: string) {
	if (!isValidS3Path(path)) throw new Error('Invalid S3 upload path');
	return path.slice('s3/'.length);
}

function getS3Storage() {
	const {
		configuration: { s3 },
	} = getUploadStorageSettings();
	if (!s3) throw new Error('Configure an S3 bucket to access S3 uploads');
	if (runtime?.settings !== s3) {
		runtime = {
			settings: s3,
			client: new S3Client({
				region: s3.region,
				endpoint: s3.endpoint ?? undefined,
				forcePathStyle: s3.forcePathStyle,
				credentials: s3.credentials ? { ...s3.credentials } : undefined,
				requestChecksumCalculation: 'WHEN_REQUIRED',
				responseChecksumValidation: 'WHEN_REQUIRED',
			}),
		};
	}
	return { client: runtime.client, bucket: s3.bucket };
}

function getObjectLocation(path: string) {
	const { client, bucket } = getS3Storage();
	return { client, object: { Bucket: bucket, Key: getObjectKey(path) } };
}

export function isS3Error(error: unknown, status: number) {
	return error instanceof S3ServiceException && error.$metadata.httpStatusCode === status;
}

export async function uploadS3File({
	source,
	destination,
	size,
}: {
	source: string;
	destination: string;
	size: number;
}) {
	const { client, object } = getObjectLocation(destination);
	const body = createReadStream(source);
	try {
		await new Upload({
			client,
			params: { ...object, Body: body, ContentLength: size },
			partSize: Math.max(8 * 1_024 * 1_024, Math.ceil(size / 10_000)),
			queueSize: 2,
		}).done();
	} finally {
		body.destroy();
	}
}

export async function readS3File(path: string, range?: string) {
	const { client, object } = getObjectLocation(path);
	const { Body, ...headers } = await client.send(new GetObjectCommand({ ...object, Range: range }));
	if (!(Body instanceof Readable)) throw new Error('Expected an S3 object stream');
	return { body: Body, ...headers };
}

export async function statS3File(path: string) {
	const { client, object } = getObjectLocation(path);
	return client.send(new HeadObjectCommand(object));
}

export async function beginS3Upload(path: string) {
	const { client, object } = getObjectLocation(path);
	const { UploadId } = await client.send(new CreateMultipartUploadCommand(object));
	if (!UploadId) throw new Error('S3 did not return an upload ID');
	return UploadId;
}

export async function signS3UploadPart({
	path,
	uploadId,
	partNumber,
	size,
	expiresIn,
}: {
	path: string;
	uploadId: string;
	partNumber: number;
	size: number;
	expiresIn: number;
}) {
	const { client, object } = getObjectLocation(path);
	return getSignedUrl(
		client,
		new UploadPartCommand({ ...object, UploadId: uploadId, PartNumber: partNumber, ContentLength: size }),
		{
			expiresIn,
			signableHeaders: new Set(['content-length']),
		},
	);
}

export async function listS3UploadParts(path: string, uploadId: string) {
	const { client, object } = getObjectLocation(path);
	const parts = [];
	for await (const response of paginateListParts({ client }, { ...object, UploadId: uploadId })) {
		parts.push(...(response.Parts ?? []));
		if (response.IsTruncated === false) break;
	}
	return parts;
}

export async function completeS3Upload(path: string, uploadId: string, parts: readonly CompletedPart[]) {
	const { client, object } = getObjectLocation(path);
	await client.send(
		new CompleteMultipartUploadCommand({ ...object, UploadId: uploadId, MultipartUpload: { Parts: [...parts] } }),
	);
}

export async function abortS3Upload(path: string, uploadId: string) {
	const { client, object } = getObjectLocation(path);
	try {
		await client.send(new AbortMultipartUploadCommand({ ...object, UploadId: uploadId }));
	} catch (error) {
		if (!isS3Error(error, 404)) throw error;
	}
}

export async function deleteS3Files(paths: readonly string[]) {
	const failed = new Set<string>();
	if (!paths.length) return failed;
	const { client, bucket } = getS3Storage();
	for (let offset = 0; offset < paths.length; offset += 1_000) {
		const batch = paths.slice(offset, offset + 1_000).map((path) => ({ Key: getObjectKey(path) }));
		const { Errors } = await client.send(
			new DeleteObjectsCommand({
				Bucket: bucket,
				Delete: { Objects: batch, Quiet: true },
			}),
		);
		for (const error of Errors ?? []) {
			if (!error.Key) throw new Error('S3 deletion failed without an object key');
			failed.add(`s3/${error.Key}`);
		}
	}
	return failed;
}
