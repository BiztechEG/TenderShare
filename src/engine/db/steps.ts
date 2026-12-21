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
    {
      step: 8,
      name: 'comment_replies and reply_messages',
      // One reply at most to each comment (ENG-02, ADR-079). kind says who wrote the text: the AI, a fixed thanks, or
      // the admin; it is empty while the admin is to write it. state: `waiting` for a press, `admin` for the admin's
      // text, `approved` to be sent, `sending` while its call is under way, then `sent`, `failed` (refused) or `unknown`
      // (it may have gone: never sent again by itself); `dropped` when the admin said no reply, `deleted` when the
      // admin deleted it after it went. ai_day is the Cairo day of the AI's answer, for the daily cap; suggested is
      // the AI's reply that failed its check, shown to the admin. sent_id is the platform's ID of the reply
      // (Telegram's "<group chat>:<message>"); auto is 1 for a reply that went with no press (REPLY_APPROVAL=off).
      // decided_by and deleted_by hold who pressed, as JSON. Every time is an ISO stamp.
      // reply_messages holds the bot's messages to the admin chats about a reply: `approve` (its buttons), `answer`
      // (the admin to write it) and `sent` (its delete button); closed_at once their buttons are taken off.
      sql: `CREATE TABLE comment_replies (
        id INTEGER PRIMARY KEY,
        comment_id INTEGER NOT NULL UNIQUE REFERENCES comments (id),
        kind TEXT CHECK (kind IN ('ai', 'thanks', 'admin')),
        state TEXT NOT NULL CHECK (state IN ('waiting', 'admin', 'approved', 'sending', 'sent', 'failed', 'unknown', 'dropped', 'deleted')),
        text TEXT,
        why TEXT,
        suggested TEXT,
        ai_day TEXT,
        auto INTEGER NOT NULL DEFAULT 0,
        made_at TEXT NOT NULL,
        decided_at TEXT,
        decided_by TEXT,
        sent_at TEXT,
        sent_id TEXT,
        last_error TEXT,
        deleted_at TEXT,
        deleted_by TEXT
      );
      CREATE INDEX comment_replies_state ON comment_replies (state, id);
      CREATE INDEX comment_replies_ai_day ON comment_replies (ai_day);
      CREATE TABLE reply_messages (
        id INTEGER PRIMARY KEY,
        reply_id INTEGER NOT NULL REFERENCES comment_replies (id),
        purpose TEXT NOT NULL CHECK (purpose IN ('approve', 'answer', 'sent')),
        chat_id TEXT NOT NULL,
        message_id INTEGER NOT NULL,
        sent_at TEXT NOT NULL,
        closed_at TEXT,
        UNIQUE (chat_id, message_id)
      );
      CREATE INDEX reply_messages_reply ON reply_messages (reply_id, closed_at);`,
    },
    {
      step: 9,
      name: 'comment_hides',
      // One hide at most for each comment sorted negative or spam (ENG-03, ADR-080): hidden on Facebook and Instagram,
      // deleted on Telegram; the comment's text stays in comments. state: `waiting` after a lost answer (tried again),
      // `hidden`, `gone` (deleted on Telegram before the program got to it) or `failed` (refused, or 3 lost answers).
      // tries counts the lost answers; made_at and done_at are ISO stamps.
      sql: `CREATE TABLE comment_hides (
        id INTEGER PRIMARY KEY,
        comment_id INTEGER NOT NULL UNIQUE REFERENCES comments (id),
        state TEXT NOT NULL CHECK (state IN ('waiting', 'hidden', 'gone', 'failed')),
        tries INTEGER NOT NULL DEFAULT 0,
        made_at TEXT NOT NULL,
        done_at TEXT,
        last_error TEXT
      );
      CREATE INDEX comment_hides_state ON comment_hides (state, comment_id);`,
    },
    {
      step: 10,
      name: 'messages, message_replies and message_reply_messages',
      // The messages to the Facebook page and the Instagram account (ENG-05, ADR-081), each kept once by its platform's
      // ID, with its sender (who a reply goes to) and its conversation's link; sorted as the comments are.
      // message_replies and message_reply_messages are comment_replies and reply_messages for them; `late` is a reply
      // that can no longer go, past Meta's 24-hour window.
      sql: `CREATE TABLE messages (
        id INTEGER PRIMARY KEY,
        platform TEXT NOT NULL,
        message_id TEXT NOT NULL,
        conversation_id TEXT NOT NULL,
        sender_id TEXT NOT NULL,
        sender_name TEXT,
        text TEXT NOT NULL,
        link TEXT NOT NULL,
        created_at TEXT NOT NULL,
        kept_at TEXT NOT NULL,
        sort TEXT CHECK (sort IN ('question', 'thanks', 'negative', 'spam', 'other')),
        sorted_at TEXT,
        sort_tries INTEGER NOT NULL DEFAULT 0,
        sort_error TEXT,
        UNIQUE (platform, message_id)
      );
      CREATE INDEX messages_waiting ON messages (sort, sort_tries, id);
      CREATE INDEX messages_sender ON messages (platform, sender_id, created_at);
      CREATE TABLE message_replies (
        id INTEGER PRIMARY KEY,
        message_id INTEGER NOT NULL UNIQUE REFERENCES messages (id),
        kind TEXT CHECK (kind IN ('ai', 'thanks', 'admin')),
        state TEXT NOT NULL CHECK (state IN ('waiting', 'admin', 'approved', 'sending', 'sent', 'failed', 'unknown', 'dropped', 'deleted', 'late')),
        text TEXT,
        why TEXT,
        suggested TEXT,
        ai_day TEXT,
        auto INTEGER NOT NULL DEFAULT 0,
        made_at TEXT NOT NULL,
        decided_at TEXT,
        decided_by TEXT,
        sent_at TEXT,
        sent_id TEXT,
        last_error TEXT,
        deleted_at TEXT,
        deleted_by TEXT
      );
      CREATE INDEX message_replies_state ON message_replies (state, id);
      CREATE INDEX message_replies_ai_day ON message_replies (ai_day);
      CREATE TABLE message_reply_messages (
        id INTEGER PRIMARY KEY,
        reply_id INTEGER NOT NULL REFERENCES message_replies (id),
        purpose TEXT NOT NULL CHECK (purpose IN ('approve', 'answer', 'sent')),
        chat_id TEXT NOT NULL,
        message_id INTEGER NOT NULL,
        sent_at TEXT NOT NULL,
        closed_at TEXT,
        UNIQUE (chat_id, message_id)
      );
      CREATE INDEX message_reply_messages_reply ON message_reply_messages (reply_id, closed_at);`,
    },
    {
      step: 11,
      name: 'post_targets.deleted_at, bot_messages.self_approved and published_messages',
      // APPROVAL=off (APR-15, ADR-082): a published target the admin deleted from the bot keeps its state and link,
      // with when it was deleted. published_messages is the admin's message about a post that went out, one per post
      // and chat, edited as more of its platforms go out: `message_id` is null until it is sent, `pending` asks for a
      // send or an edit (a count, so one asked during a send is not lost), `closed_at` is set once its delete button is
      // taken off. bot_messages.self_approved: the message offered a post the program approved by itself, with no
      // approve button. When the post changes between the two at the same revision, the message is sent again the other
      // way once the old one's buttons are off, and the revision's row then holds the new message.
      sql: `ALTER TABLE post_targets ADD COLUMN deleted_at TEXT;
      ALTER TABLE bot_messages ADD COLUMN self_approved INTEGER NOT NULL DEFAULT 0;
      CREATE TABLE published_messages (
        id INTEGER PRIMARY KEY,
        post_id INTEGER NOT NULL REFERENCES posts (id),
        chat_id TEXT NOT NULL,
        message_id INTEGER,
        pending INTEGER NOT NULL DEFAULT 1,
        made_at TEXT NOT NULL,
        sent_at TEXT,
        closed_at TEXT,
        UNIQUE (post_id, chat_id)
      );
      CREATE INDEX published_messages_pending ON published_messages (pending, closed_at);`,
    },
    {
      step: 12,
      name: 'comment_hides.shown_at and shown_by',
      // A hidden comment the admin showed again from the board (ENG-06, ADR-084): when, and who as JSON. Its state stays
      // `hidden`, so it is never hidden again by itself.
      sql: `ALTER TABLE comment_hides ADD COLUMN shown_at TEXT;
      ALTER TABLE comment_hides ADD COLUMN shown_by TEXT;`,
    },
    {
      step: 13,
      name: 'message_replies.reminded_at',
      // When a message's reply still waiting for the admin was reminded that its window ends (ENG-08, ADR-097): once a reply.
      sql: 'ALTER TABLE message_replies ADD COLUMN reminded_at TEXT;',
    },
  ],
};
