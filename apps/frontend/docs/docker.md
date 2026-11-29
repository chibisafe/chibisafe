# Docker deployment

Chibisafe ships as one image on Docker Hub (`chibisafe/chibisafe`) and GHCR (`ghcr.io/chibisafe/chibisafe`). It runs the frontend and API under s6-overlay and publishes HTTP port 24424. The API listens on loopback inside the container. An external reverse proxy terminates HTTPS.

## Configure and run

Copy [the example environment file](../../../docker/compose.env.example) to `docker/compose.env` for Compose or `chibisafe.env` for Docker directly. Set the following values.

- `PUBLIC_ORIGIN` is the public HTTPS origin without a trailing slash, for example `https://vault.example.com`. The API trusts that origin by default.
- `JWT_SECRET` is a signing secret of at least 32 bytes. Generate it with `openssl rand -hex 32` and keep it stable across container replacements.
- `INSTANCE_ADMIN_USERNAME` and `INSTANCE_ADMIN_PASSWORD` create the first administrator on an empty database. Use a username of 3 to 24 letters, numbers, or underscores and a password of at least 12 characters and at most 72 UTF-8 bytes.
- `FRONTEND_TRUST_PROXY_HOPS` specifies the number of trusted reverse proxies in front of Chibisafe. The example file uses one. Use zero to ignore forwarded client addresses. When trusting proxies, restrict direct access to the published port and have your proxy overwrite or append the real client address in `X-Forwarded-For`.

For a standalone command, see [Install with Docker](../../../README.md#install-with-docker). To deploy a published image with Compose, set `CHIBISAFE_IMAGE` to its full name and tag in `docker/compose.env`, then run:

```sh
docker compose --env-file docker/compose.env -f docker/compose.yml pull chibisafe
docker compose --env-file docker/compose.env -f docker/compose.yml up --no-build -d
```

To build and run the local checkout, use the same Compose file with `up --build -d` and omit `CHIBISAFE_IMAGE`. Or build the image directly with `docker build -f docker/api/Dockerfile -t chibisafe:local .`

Forward every public path to Chibisafe. Preserve Host, support streaming responses and upload bodies, and use HTTPS for secure browser session cookies. Compose binds the HTTP port to `127.0.0.1:24424` by default. Set `BIND_ADDRESS` and `PORT` in Compose if your reverse proxy needs a different upstream address.

| Public path | Backend destination |
| --- | --- |
| `/api/*` and the OAuth discovery endpoints under `/.well-known/` | Same path and query string |
| `/<filename>` | `/api/media/<filename>` |
| `/thumbnails/<filename>` | `/api/media/thumbnails/<filename>` |

Startup applies Drizzle migrations to the database volume before starting the API. The frontend starts after the API is ready. Both processes run as UID/GID 1000. The health check requests the login page and the API readiness endpoint through the frontend. If either process exits unexpectedly, the container exits so Docker can restart it.

Keep persistent mounts at `/app/database` and `/app/uploads`. Back up both before upgrading. `docker compose down` preserves the named volumes. Existing v7 databases without a migration journal require the API's baseline procedure.

## Export a v6 database

The optional `migrate-v6` Compose service uses the same Chibisafe image. It exports a fresh v7 SQLite database, a consistent copy of the v6 database, and a JSON migration report. It reads original and thumbnail dimensions with ExifTool. The source mounts are read-only.

Stop v6 and v7 before exporting. Set `V6_DATABASE_DIR` to the directory holding `database.sqlite`, `V6_UPLOADS_DIR` to the source uploads, and `V6_MIGRATION_OUTPUT` to an existing writable export directory. Relative paths are resolved from `docker/compose.yml`. The defaults point to `v6/database`, `v6/uploads`, and `migration-output` under the repository root.

```sh
mkdir -p migration-output
docker compose --env-file docker/compose.env -f docker/compose.yml run --rm --no-deps migrate-v6
```

Build the Compose image first when running from source, or pull the published tag configured in `CHIBISAFE_IMAGE`. At the prompts, enter the container paths `/migration/source-db/database.sqlite`, `/migration/uploads`, and `/migration/output/v7`. The `v7` export directory must be new. For automation, use `run -T` and pass `--source-db`, `--source-uploads`, and `--output` after the service name. Set `--concurrency` to 1 through 16 to control media scanning.

Install the exported `database/local.db` into a fresh v7 database mount with ownership set to UID/GID 1000. Preserve `legacy-v6.sqlite` and `migration-report.json`. Prepare the uploads separately. Copy v6 still thumbnails from `thumbs/` to `thumbnails/` and flatten video previews from `thumbs/preview/` into `thumbnails/`. Use the report from the same export as the database. Each fresh export generates new random names for files that need a replacement.

Keep compatible v6 filenames exactly as written, including short names. For entries in `renamedFiles`, copy the source original to its reported v7 filename. Keep quarantined bytes under `uploads/quarantine/` using `renamedQuarantineFiles`. In v7, regenerate previews for files in `thumbnailsToRegenerate` from their originals. Two originals such as `a.jpg` and `a.png` keep both links, but their shared v6 thumbnail name cannot distinguish them. Extensionless and other renamed originals need their new URLs. The report also lists missing media.

S3 or watched files stop the export because v7 uses local storage. V6-only records such as snippets and shortened links remain in the backup.
