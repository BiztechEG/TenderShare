import type { SchemaOwner } from '../../engine/db/database.ts';

/** The tender idea's schema steps; they run after the engine's (overview §3). */
export const TENDERS_SCHEMA: SchemaOwner = {
  owner: 'tenders',
  steps: [
    {
      step: 1,
      name: 'tenders and tender_fetches',
      sql: `CREATE TABLE tenders (
        id INTEGER PRIMARY KEY,
        access TEXT NOT NULL CHECK (access IN ('free', 'paid')),
        published_on TEXT NOT NULL,
        deadline TEXT NOT NULL,
        -- The tender as the API sent it, JSON; captions and images are built from this (ADR-003)
        record TEXT NOT NULL,
        first_fetched_at TEXT NOT NULL,
        last_fetched_at TEXT NOT NULL
      );
      CREATE INDEX tenders_published_on ON tenders (published_on);
      CREATE TABLE tender_fetches (
        id INTEGER PRIMARY KEY,
        -- Cairo date of the fetch, for "has today been fetched"
        day TEXT NOT NULL,
        started_at TEXT NOT NULL,
        finished_at TEXT NOT NULL,
        access TEXT NOT NULL,
        since TEXT NOT NULL,
        outcome TEXT NOT NULL CHECK (outcome IN ('ok', 'failed', 'refused', 'stopped')),
        tries INTEGER NOT NULL,
        tender_count INTEGER,
        reason TEXT
      );`,
    },
    {
      step: 2,
      name: 'tender_fetches.left_out',
      // How many tenders a successful fetch left out for their own problems (SRC-08, ADR-020)
      sql: 'ALTER TABLE tender_fetches ADD COLUMN left_out INTEGER',
    },
    {
      step: 3,
      name: 'image_usage',
      sql: `CREATE TABLE image_usage (
        id INTEGER PRIMARY KEY,
        -- The library image, relative to assets/sectors (CNT-04)
        image TEXT NOT NULL,
        tender_id INTEGER NOT NULL,
        used_at TEXT NOT NULL
      );
      CREATE INDEX image_usage_image ON image_usage (image);`,
    },
  ],
};
