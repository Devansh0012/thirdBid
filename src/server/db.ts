import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { createHash, randomBytes } from "node:crypto";

export const token = () => randomBytes(32).toString("hex");
export const digest = (value: string) => createHash("sha256").update(value).digest("hex");

let connection: Database.Database | undefined;

export function db() {
  if (connection?.open) return connection;
  const path = process.env.THIRDBID_DB || "data/thirdbid.db";
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const sqlite = new Database(path);
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("journal_mode = WAL");
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS buyers (
      id TEXT PRIMARY KEY, token_digest TEXT UNIQUE NOT NULL
    );
    CREATE TABLE IF NOT EXISTS rfqs (
      id TEXT PRIMARY KEY, buyer_id TEXT NOT NULL REFERENCES buyers(id),
      title TEXT NOT NULL, policy_json TEXT NOT NULL, created_at TEXT NOT NULL,
      opens_at TEXT, closes_at TEXT
    );
    CREATE TABLE IF NOT EXISTS suppliers (
      id TEXT PRIMARY KEY, rfq_id TEXT NOT NULL REFERENCES rfqs(id),
      name TEXT NOT NULL, domain TEXT, norm_key TEXT NOT NULL, crustdata_id TEXT,
      source TEXT NOT NULL, UNIQUE(rfq_id, norm_key)
    );
    CREATE TABLE IF NOT EXISTS invitations (
      id TEXT PRIMARY KEY, rfq_id TEXT NOT NULL REFERENCES rfqs(id),
      supplier_id TEXT UNIQUE NOT NULL REFERENCES suppliers(id),
      token_digest TEXT UNIQUE NOT NULL, expires_at TEXT NOT NULL,
      redeemed_at TEXT, session_digest TEXT UNIQUE, session_expires_at TEXT
    );
    CREATE TABLE IF NOT EXISTS bid_versions (
      id TEXT PRIMARY KEY, invitation_id TEXT NOT NULL REFERENCES invitations(id),
      revision INTEGER NOT NULL, fields_json TEXT NOT NULL, total_paise INTEGER NOT NULL,
      eligibility TEXT NOT NULL, findings_json TEXT NOT NULL, submitted_at TEXT NOT NULL,
      UNIQUE(invitation_id, revision)
    );
    CREATE TABLE IF NOT EXISTS orders (
      po_number TEXT PRIMARY KEY, rfq_id TEXT UNIQUE NOT NULL REFERENCES rfqs(id),
      bid_version_id TEXT NOT NULL REFERENCES bid_versions(id), total_paise INTEGER NOT NULL,
      policy_json TEXT NOT NULL, approved_at TEXT NOT NULL, receipt_json TEXT NOT NULL
    );
  `);
  connection = sqlite;
  return sqlite;
}
