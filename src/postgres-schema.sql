CREATE SCHEMA IF NOT EXISTS dailynote;
CREATE TABLE IF NOT EXISTS dailynote.schema_migrations (
 version integer PRIMARY KEY,
 installed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS dailynote.records (
 collection text NOT NULL,
 id bigint NOT NULL,
 payload jsonb NOT NULL,
 PRIMARY KEY (collection, id)
);
CREATE UNIQUE INDEX IF NOT EXISTS dailynote_unique_username ON dailynote.records ((payload->>'username')) WHERE collection='users';
CREATE TABLE IF NOT EXISTS dailynote.counters (
 collection text PRIMARY KEY,
 last_id bigint NOT NULL
);
CREATE TABLE IF NOT EXISTS dailynote.deliveries (
 collection text NOT NULL,
 delivery_key text NOT NULL,
 PRIMARY KEY (collection, delivery_key)
);
CREATE TABLE IF NOT EXISTS dailynote.backup_receipts (
 receipt_key text PRIMARY KEY,
 payload jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS dailynote.sessions (
 token text PRIMARY KEY,
 expires_at timestamptz NOT NULL,
 payload jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS dailynote_sessions_expiry ON dailynote.sessions (expires_at);
CREATE TABLE IF NOT EXISTS dailynote.file_chunks (
 name text PRIMARY KEY,
 content bytea NOT NULL
);
CREATE TABLE IF NOT EXISTS dailynote.oauth_state (
 state_key text PRIMARY KEY,
 expires_at timestamptz NOT NULL,
 payload jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS dailynote_oauth_expiry ON dailynote.oauth_state (expires_at);
