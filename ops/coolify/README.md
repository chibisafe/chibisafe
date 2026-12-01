# Coolify API deployment

This runbook deploys the standalone API for a separately hosted frontend or API clients. For the combined v7 application, use the [Docker deployment guide](https://chibisafe.app/docs/installation/running-with-docker).

Create a Git-backed **Application** in Coolify, select the branch or release you intend to deploy and the **Docker Compose** build pack, set **Base Directory** to `/`, and set **Docker Compose Location** to `docker-compose.coolify.yml`. Use the repository root as the build context. In the parsed Compose services, set **Domains for api** to `https://files.example.com:3001` (replace the hostname). The `:3001` suffix selects the container port, while visitors use standard HTTPS. Let Coolify terminate HTTPS and do not enable Raw Compose Deployment.

Under **Environment Variables**, set `PUBLIC_ORIGIN` and `TRUSTED_ORIGINS` to the public HTTPS API origin without `:3001`, for example `https://files.example.com`. Generate a long random `JWT_SECRET`. For a fresh installation, set `INSTANCE_ADMIN_USERNAME` and `INSTANCE_ADMIN_PASSWORD` before the first deployment. The values in [`.env.example`](./.env.example) are placeholders, not production credentials. Keep `API_CACHE_BACKEND=memory` unless an external cache is deliberately configured.

The Compose-owned `database-data` and `uploads-data` volumes must persist across deployments. Coolify may prefix their actual Docker names; inspect **Persistent Storage** or the deployable Compose definition before copying data. Keep the database and uploads together when backing up or moving an installation. The `storage` job sets ownership, `migrate` applies committed Drizzle migrations, then the API starts.

For a fresh installation, set DNS to the Coolify server, save the application configuration, deploy, and wait for `storage` and `migrate` to complete and the API to become healthy. Confirm `/api/ready` returns `{"status":"ok"}`. Check the application and service logs if a container does not become healthy.

## Existing SQLite installation

1. Stop the old application's writers and back up its SQLite database and uploads directory together. Include the database's `-wal` and `-shm` files if they exist, or make a SQLite backup using the SQLite backup API. Keep the old deployment available for rollback.
2. On a **copy** of that database, check whether it has a `__drizzle_migrations` table. If it has none, run `DATABASE_FILE=/absolute/path/to/copied/local.db pnpm --filter @files/api db:baseline` from this repository root. The command checks schema and integrity before recording the initial migration. If it reports drift, inspect and resolve the difference; do not force the journal. If the table already exists, skip baselining. Drizzle upgrades its old journal format during migration.
3. Run `DATABASE_FILE=/absolute/path/to/copied/local.db pnpm db:migrate` on the copy and verify its data. Then create the Git-backed Coolify application without assigning the production domain yet. Populate its `database-data` volume with the migrated `local.db` (and any associated SQLite files) and its `uploads-data` volume with the existing uploads. If Coolify has already started the new stack to create the volumes, stop it before replacing its data. Check the actual Docker volume names in Coolify; a new resource normally gets new, prefixed volume names.
4. Assign a temporary HTTPS domain to **Domains for api** and set `PUBLIC_ORIGIN` and `TRUSTED_ORIGINS` to that temporary origin. Deploy the new stack and wait for the migration job and health checks. Verify login, existing files, thumbnail URLs, and uploads. Then move the production domain from the old resource to **Domains for api** on the new application and set `PUBLIC_ORIGIN` and `TRUSTED_ORIGINS` to that final HTTPS origin. Redeploy and verify again. Do not attach one hostname to both resources at once.

The latest migrations copy each role's effective permissions onto the role, keep the newest duplicate metadata row per file, and discard rows with null references plus settings for features that no longer exist. Verify this cleanup against the database copy before deploying it to the production volume.

For a fresh installation, no baseline is needed. The migration service creates the schema. A temporary origin used during verification may require users to re-register passkeys on the final hostname because WebAuthn credentials are tied to the site identity.

The edge proxy routes requests directly to the API on port 3001. With `TRUST_PROXY=1`, restrict direct access to the trusted proxy.
