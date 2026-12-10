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
    {
      step: 2,
      name: 'posts, post_items, post_targets and events',
      // Times are local (the program runs in Cairo time): planned_at and ends_at "YYYY-MM-DDTHH:MM", other stamps ISO.
      sql: `CREATE TABLE posts (
        id INTEGER PRIMARY KEY,
        kind TEXT NOT NULL,
        ends_at TEXT,
        revision INTEGER NOT NULL DEFAULT 1,
        -- {"telegram": "…", "facebook": "…"}: the caption per platform, JSON
        captions TEXT NOT NULL,
        image TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE post_items (
        post_id INTEGER NOT NULL REFERENCES posts (id),
        item_kind TEXT NOT NULL,
        item_id TEXT NOT NULL,
        PRIMARY KEY (post_id, item_kind, item_id)
      );
      CREATE INDEX post_items_item ON post_items (item_kind, item_id);
      CREATE TABLE post_targets (
        id INTEGER PRIMARY KEY,
        post_id INTEGER NOT NULL REFERENCES posts (id),
        platform TEXT NOT NULL,
        planned_at TEXT NOT NULL,
        state TEXT NOT NULL CHECK (state IN ('prepared', 'approved', 'rejected', 'expired', 'publishing', 'published', 'failed', 'unknown')),
        approved_revision INTEGER,
        approved_by TEXT,
        approved_at TEXT,
        external_id TEXT,
        attempts INTEGER NOT NULL DEFAULT 0,
        last_error TEXT,
        screenshot TEXT,
        UNIQUE (post_id, platform)
      );
      CREATE INDEX post_targets_state ON post_targets (state, planned_at);
      CREATE TABLE events (
        id INTEGER PRIMARY KEY,
        at TEXT NOT NULL,
        post_id INTEGER NOT NULL REFERENCES posts (id),
        target_id INTEGER REFERENCES post_targets (id),
        revision INTEGER NOT NULL,
        source TEXT NOT NULL,
        action TEXT NOT NULL,
        detail TEXT
      );
      CREATE INDEX events_post ON events (post_id);`,
    },
    {
      step: 3,
      name: 'bot_messages',
      // The approval bot's message with buttons for one revision of a post, per admin chat (APR-02); closed_at is set
      // once its buttons are taken off (the post changed, or has nothing waiting any more).
      sql: `CREATE TABLE bot_messages (
        id INTEGER PRIMARY KEY,
        post_id INTEGER NOT NULL REFERENCES posts (id),
        revision INTEGER NOT NULL,
        chat_id TEXT NOT NULL,
        message_id INTEGER NOT NULL,
        sent_at TEXT NOT NULL,
        closed_at TEXT,
        UNIQUE (post_id, revision, chat_id)
      );
      CREATE INDEX bot_messages_open ON bot_messages (closed_at);`,
    },
    {
      step: 4,
      name: 'stories: post_targets.format and posts.story_image',
      // A story is a target of its own (EXT-01, ADR-051): one target per post, platform and format. The table is made
      // again to change its UNIQUE rule; its rows keep their IDs, which events point at. story_image is empty for a
      // post with no story.
      foreignKeysOff: true,
      sql: `CREATE TABLE post_targets_new (
        id INTEGER PRIMARY KEY,
        post_id INTEGER NOT NULL REFERENCES posts (id),
        platform TEXT NOT NULL,
        format TEXT NOT NULL DEFAULT 'feed' CHECK (format IN ('feed', 'story')),
        planned_at TEXT NOT NULL,
        state TEXT NOT NULL CHECK (state IN ('prepared', 'approved', 'rejected', 'expired', 'publishing', 'published', 'failed', 'unknown')),
        approved_revision INTEGER,
        approved_by TEXT,
        approved_at TEXT,
        external_id TEXT,
        attempts INTEGER NOT NULL DEFAULT 0,
        last_error TEXT,
        screenshot TEXT,
        UNIQUE (post_id, platform, format)
      );
      INSERT INTO post_targets_new (id, post_id, platform, planned_at, state, approved_revision, approved_by, approved_at, external_id, attempts, last_error, screenshot)
        SELECT id, post_id, platform, planned_at, state, approved_revision, approved_by, approved_at, external_id, attempts, last_error, screenshot FROM post_targets;
      DROP TABLE post_targets;
      ALTER TABLE post_targets_new RENAME TO post_targets;
      CREATE INDEX post_targets_state ON post_targets (state, planned_at);
      ALTER TABLE posts ADD COLUMN story_image TEXT;`,
    },
    {
      step: 5,
      name: 'posts.alt_text',
      // A post's alt text (CNT-14, ADR-053); empty for one made before it, which publishes as before.
      sql: 'ALTER TABLE posts ADD COLUMN alt_text TEXT;',
    },
    {
      step: 6,
      name: 'alerts',
      // Each alert to each admin chat, kept until Telegram takes it (APR-11, ADR-070): `waiting` to be sent, `sending`
      // while a send is under way, `sent`, or `unknown` when Telegram may have it and it is never sent again by itself.
      // happened_at and sent_at are ISO stamps.
      sql: `CREATE TABLE alerts (
        id INTEGER PRIMARY KEY,
        chat_id TEXT NOT NULL,
        text TEXT NOT NULL,
        happened_at TEXT NOT NULL,
        state TEXT NOT NULL CHECK (state IN ('waiting', 'sending', 'sent', 'unknown')),
        tries INTEGER NOT NULL DEFAULT 0,
        last_error TEXT,
        sent_at TEXT
      );
      CREATE INDEX alerts_state ON alerts (state, chat_id, id);`,
    },
    {
      step: 7,
      name: 'comments, comment_threads and comment_marks',
      // The comments on the program's posts (ENG-01, ADR-078), each kept once by its platform's ID: Telegram's is
      // "<group chat>:<message>". created_at, kept_at and sorted_at are ISO stamps; sort stays empty until the AI sorts it.
      // comment_threads ties a Telegram discussion group's automatic forward to its channel post; comment_marks holds
      // what a Facebook or Instagram post's comments looked like when they were last read, so an unchanged post is not
      // read again.
      sql: `CREATE TABLE comments (
        id INTEGER PRIMARY KEY,
        platform TEXT NOT NULL,
        comment_id TEXT NOT NULL,
        target_id INTEGER NOT NULL REFERENCES post_targets (id),
        post_id INTEGER NOT NULL REFERENCES posts (id),
        parent_id TEXT,
        author_id TEXT,
        author_name TEXT,
        text TEXT NOT NULL,
        created_at TEXT NOT NULL,
        kept_at TEXT NOT NULL,
        sort TEXT CHECK (sort IN ('question', 'thanks', 'negative', 'spam', 'other')),
        sorted_at TEXT,
        sort_tries INTEGER NOT NULL DEFAULT 0,
        sort_error TEXT,
        UNIQUE (platform, comment_id)
      );
      CREATE INDEX comments_waiting ON comments (sort, sort_tries, id);
      CREATE INDEX comments_target ON comments (target_id);
      CREATE TABLE comment_threads (
        chat_id TEXT NOT NULL,
        message_id INTEGER NOT NULL,
        channel_id TEXT NOT NULL,
        channel_username TEXT,
        channel_message_id INTEGER NOT NULL,
        kept_at TEXT NOT NULL,
        PRIMARY KEY (chat_id, message_id)
      );
      CREATE TABLE comment_marks (
        target_id INTEGER PRIMARY KEY REFERENCES post_targets (id),
        mark TEXT NOT NULL,
        read_at TEXT NOT NULL
      );`,
    },
  ],
};
