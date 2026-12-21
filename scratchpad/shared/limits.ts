export const DOCUMENT_NAME = "scratchpad";
export const TEXT_FIELD = "content";

/** Maximum size of the shared plain-text document, in UTF-8 bytes. */
export const MAX_DOCUMENT_BYTES = 1024 * 1024;

/** Keep this many dated daily snapshots (in addition to restic backups). */
export const DAILY_SNAPSHOT_RETENTION = 30;
