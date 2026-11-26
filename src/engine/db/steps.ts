import type { SchemaOwner } from './database.ts';

/** The engine's schema steps (overview §3). Each table is added by the card that first uses it. */
export const ENGINE_SCHEMA: SchemaOwner = {
  owner: 'engine',
  steps: [
    {
      step: 1,
      name: 'settings_state',
      // Values the admin changes while the program runs, and the engine's own marks (kill switch, last backup).
      sql: `CREATE TABLE settings_state (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        changed_at TEXT NOT NULL
      )`,
    },
  ],
};
