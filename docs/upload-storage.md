# Configure upload storage

The API stores originals on disk by default. To use network storage, either configure an S3-compatible bucket or mount a network filesystem at `/app/uploads`.

## Use an S3-compatible bucket

Create a private bucket. Give the API credentials permission to read, write, and delete objects and abort multipart uploads. On AWS, grant `s3:ListBucket` so the API can distinguish a missing object from a permissions error.

### Configure through the API

With **Manage library settings** permission, send `PATCH /api/v1/settings/upload-storage` with the bucket settings. For a provider with a custom endpoint, include its access credentials.

```json
{
	"mode": "s3",
	"s3": {
		"bucket": "files",
		"region": "us-east-1",
		"endpoint": "https://s3.example.com",
		"forcePathStyle": true,
		"credentials": {
			"accessKeyId": "replace-with-access-key",
			"secretAccessKey": "replace-with-secret-key"
		}
	}
}
```

`GET /api/v1/settings/upload-storage` returns the active configuration and credential source. API settings persist in SQLite and take precedence over the environment. The API returns no credential values. Treat database backups as sensitive when you store credentials through the API.

Omitted fields keep their current values. Set `credentials` to `null` to use the AWS SDK credential chain with AWS or an endpoint configured in the environment. Include `sessionToken` with temporary credentials. Set `prefix` to a path such as `library/uploads` to group new objects within the bucket.

Send `{"mode":"local"}` to resume disk uploads and keep access to S3 originals. The API prevents bucket or endpoint changes while S3 uploads, originals, or pending deletions depend on the current location.

### Configure through the environment

1. Set `UPLOAD_STORAGE=s3` and `S3_BUCKET` on the API. Set `AWS_REGION` to the region your provider expects. The default is `us-east-1`.
2. If you use a custom provider, set `S3_ENDPOINT` to its S3 API URL. Set `S3_FORCE_PATH_STYLE=true` if the provider expects the bucket name in the URL path. Set `S3_PREFIX` if you want to store new objects under a prefix within the bucket.
3. Configure credentials through the AWS SDK credential chain. For static credentials in Compose, set `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`. Include `AWS_SESSION_TOKEN` when using temporary credentials. [AWS SDK credential sources](https://docs.aws.amazon.com/sdk-for-javascript/v3/developer-guide/setting-credentials-node.html).
4. Restart the API, upload a file, and open it through its Chibisafe URL.

New originals go to S3. Existing originals stay on disk and keep their URLs. The API streams downloads from the bucket and checks quarantine before serving a file. Keep the bucket private so access goes through Chibisafe.

Keep the uploads volume for thumbnails, temporary upload chunks, and media processing. Keep the database, uploads volume, and bucket objects together when backing up an installation.

To switch new uploads back to disk, set `UPLOAD_STORAGE=local`. Keep the bucket configuration and credentials so the API can still read and delete previously uploaded objects.

The v6 import command accepts local files. Existing v6 S3 objects require a separate migration.

## Use a mounted network filesystem

Mount the network share at `/app/uploads` in the API container and keep SQLite on its database volume. Give UID and GID `1000` write access to the share. With an NFS export that blocks root ownership changes, provision ownership on the server and configure startup ownership changes for `/app/database` only. In the single-container image, startup ownership is set by [initialize.sh](../docker/rootfs/usr/local/lib/chibisafe/initialize.sh). The split-service Compose deployments use the `storage` service.
