CREATE TABLE `passkey_challenges` (
	`key_hash` text PRIMARY KEY NOT NULL,
	`challenge` text NOT NULL,
	`expires_at` integer NOT NULL
);
