import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DB_FILE, type Db, openDatabase, runSchemaSteps, SchemaError, type SchemaOwner } from '../src/engine/db/database.ts';
import { ENGINE_SCHEMA } from '../src/engine/db/steps.ts';

const open: Db[] = [];
const dirs: string[] = [];
afterEach(() => {
  for (const db of open.splice(0)) if (db.open) db.close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'tendershare-db-'));
  dirs.push(dir);
  return dir;
}
function db(dir = tempDir()): Db {
  const d = openDatabase(dir);
  open.push(d);
  return d;
}
const tables = (d: Db) =>
  (d.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[]).map((r) => r.name);
const recorded = (d: Db) => d.prepare('SELECT owner, step, name FROM schema_steps ORDER BY rowid').all();

const engine: SchemaOwner = {
  owner: 'engine',
  steps: [
    { step: 1, name: 'a', sql: 'CREATE TABLE a (id INTEGER PRIMARY KEY)' },
    { step: 2, name: 'b', sql: 'CREATE TABLE b (id INTEGER PRIMARY KEY, a_id INTEGER REFERENCES a(id))' },
  ],
};
const idea: SchemaOwner = { owner: 'tenders', steps: [{ step: 1, name: 'tenders', sql: 'CREATE TABLE tenders (id INTEGER PRIMARY KEY)' }] };

describe('ENV-05 the database file', () => {
  it('makes <DATA_DIR>/tendershare.db, and its folder, when missing; WAL and foreign keys on', () => {
    const dir = path.join(tempDir(), 'not', 'yet');
    const d = db(dir);
    expect(existsSync(path.join(dir, DB_FILE))).toBe(true);
    expect(d.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(d.pragma('foreign_keys', { simple: true })).toBe(1);
  });

  it('keeps what was written when it is opened again', () => {
    const dir = tempDir();
    const first = db(dir);
    runSchemaSteps(first, [ENGINE_SCHEMA]);
    first.prepare("INSERT INTO settings_state VALUES ('kill_switch', 'on', '2026-11-26T10:00:00Z')").run();
    first.close();
    expect(db(dir).prepare('SELECT value FROM settings_state').get()).toEqual({ value: 'on' });
  });

  it('refuses a file that is not a database', () => {
    const dir = tempDir();
    const d = db(dir);
    d.close();
    rmSync(path.join(dir, DB_FILE));
    rmSync(path.join(dir, `${DB_FILE}-wal`), { force: true });
    rmSync(path.join(dir, `${DB_FILE}-shm`), { force: true });
    writeFileSync(path.join(dir, DB_FILE), 'not a database, just text '.repeat(40));
    expect(() => db(dir)).toThrow(/not a database/);
    // The failed open closed its file: it can be removed at once.
    expect(() => rmSync(path.join(dir, DB_FILE))).not.toThrow();
  });
});

describe('ENV-05 schema steps', () => {
  it("runs the engine's steps, then the idea's, and records each", () => {
    const d = db();
    expect(runSchemaSteps(d, [engine, idea])).toEqual(['engine 1 a', 'engine 2 b', 'tenders 1 tenders']);
    expect(recorded(d)).toEqual([
      { owner: 'engine', step: 1, name: 'a' },
      { owner: 'engine', step: 2, name: 'b' },
      { owner: 'tenders', step: 1, name: 'tenders' },
    ]);
    expect(tables(d)).toEqual(['a', 'b', 'schema_steps', 'tenders']);
  });

  it('runs each step once: a second start runs nothing, a new step runs alone', () => {
    const d = db();
    runSchemaSteps(d, [engine]);
    expect(runSchemaSteps(d, [engine])).toEqual([]);
    const more = { ...engine, steps: [...engine.steps, { step: 3, name: 'c', sql: 'CREATE TABLE c (id INTEGER)' }] };
    expect(runSchemaSteps(d, [more, idea])).toEqual(['engine 3 c', 'tenders 1 tenders']);
  });

  it('leaves nothing behind when a step fails, and names its owner, number and name', () => {
    const d = db();
    const broken: SchemaOwner = {
      owner: 'engine',
      steps: [
        { step: 1, name: 'a', sql: 'CREATE TABLE a (id INTEGER)' },
        { step: 2, name: 'half', sql: 'CREATE TABLE half (id INTEGER); INSERT INTO nowhere VALUES (1)' },
      ],
    };
    expect(() => runSchemaSteps(d, [broken, idea])).toThrow(/engine step 2 "half" failed: no such table: nowhere/);
    expect(tables(d)).toEqual(['a', 'schema_steps']);
    expect(recorded(d)).toEqual([{ owner: 'engine', step: 1, name: 'a' }]);
  });

  it('refuses a database with a step this program does not know, before running anything', () => {
    const d = db();
    runSchemaSteps(d, [engine, idea]);
    const older = { owner: 'engine', steps: engine.steps.slice(0, 1) };
    expect(() => runSchemaSteps(d, [older, idea])).toThrow(SchemaError);
    expect(() => runSchemaSteps(d, [older, idea])).toThrow(/engine step 2 "b", unknown to this version/);
    expect(() => runSchemaSteps(d, [engine])).toThrow(/tenders step 1 "tenders", unknown/);
  });

  it('refuses a known step recorded under another name', () => {
    const d = db();
    runSchemaSteps(d, [engine]);
    const renamed = { owner: 'engine', steps: [engine.steps[0]!, { ...engine.steps[1]!, name: 'b2' }] };
    expect(() => runSchemaSteps(d, [renamed])).toThrow(/engine step 2 is "b" in the database but "b2" in the program/);
  });

  it('refuses an unknown or renamed step before a new step of another owner runs (RV11-05)', () => {
    const newStep: SchemaOwner = { owner: 'engine', steps: [...engine.steps, { step: 3, name: 'c', sql: 'CREATE TABLE c (id INTEGER)' }] };
    const unknown = db();
    runSchemaSteps(unknown, [engine, idea]);
    expect(() => runSchemaSteps(unknown, [newStep, { owner: 'tenders', steps: [] }])).toThrow(/tenders step 1 "tenders", unknown/);
    expect(tables(unknown)).not.toContain('c');
    expect(recorded(unknown)).toHaveLength(3);

    const renamed = db();
    runSchemaSteps(renamed, [engine, idea]);
    const otherName = { owner: 'tenders', steps: [{ ...idea.steps[0]!, name: 'tenders_v2' }] };
    expect(() => runSchemaSteps(renamed, [newStep, otherName])).toThrow(/tenders step 1 is "tenders" in the database but "tenders_v2"/);
    expect(tables(renamed)).not.toContain('c');
  });

  it('undoes a step whose own SQL worked when its record cannot be written (RV11-06)', () => {
    const d = db();
    const refused: SchemaOwner = {
      owner: 'engine',
      steps: [
        {
          step: 1,
          name: 'refuses its record',
          sql: `CREATE TABLE kept_only_with_record (id INTEGER);
            CREATE TRIGGER no_record BEFORE INSERT ON schema_steps BEGIN SELECT RAISE(ABORT, 'record refused'); END`,
        },
      ],
    };
    expect(() => runSchemaSteps(d, [refused])).toThrow(/engine step 1 "refuses its record" failed: record refused/);
    expect(tables(d)).toEqual(['schema_steps']);
    expect(d.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger'").all()).toEqual([]);
    expect(recorded(d)).toEqual([]);
  });

  it('refuses steps not numbered 1, 2, 3… in order', () => {
    const gap = { owner: 'engine', steps: [engine.steps[0]!, { ...engine.steps[1]!, step: 3 }] };
    expect(() => runSchemaSteps(db(), [gap])).toThrow(/numbered 1, 2, 3/);
  });

  it("the engine's first step makes settings_state", () => {
    const d = db();
    expect(runSchemaSteps(d, [ENGINE_SCHEMA])).toEqual(['engine 1 settings_state', 'engine 2 posts, post_items, post_targets and events', 'engine 3 bot_messages', 'engine 4 stories: post_targets.format and posts.story_image', 'engine 5 posts.alt_text', 'engine 6 alerts', 'engine 7 comments, comment_threads and comment_marks', 'engine 8 comment_replies and reply_messages', 'engine 9 comment_hides', 'engine 10 messages, message_replies and message_reply_messages', 'engine 11 post_targets.deleted_at, bot_messages.self_approved and published_messages', 'engine 12 comment_hides.shown_at and shown_by', 'engine 13 message_replies.reminded_at']);
    const columns = (d.prepare('PRAGMA table_info(settings_state)').all() as { name: string }[]).map((c) => c.name);
    expect(columns).toEqual(['key', 'value', 'changed_at']);
  });
});

describe('APR-01 schema step 2 on an existing database', () => {
  it('a database made with engine step 1 and holding data gets step 2 once; its data stays (RV16-06)', () => {
    const dir = tempDir();
    const before = db(dir);
    runSchemaSteps(before, [{ ...ENGINE_SCHEMA, steps: ENGINE_SCHEMA.steps.slice(0, 1) }]);
    before.prepare("INSERT INTO settings_state VALUES ('kill_switch', 'off', '2026-11-26T10:00:00Z')").run();
    before.close();

    const d = db(dir);
    expect(runSchemaSteps(d, [ENGINE_SCHEMA])).toEqual(['engine 2 posts, post_items, post_targets and events', 'engine 3 bot_messages', 'engine 4 stories: post_targets.format and posts.story_image', 'engine 5 posts.alt_text', 'engine 6 alerts', 'engine 7 comments, comment_threads and comment_marks', 'engine 8 comment_replies and reply_messages', 'engine 9 comment_hides', 'engine 10 messages, message_replies and message_reply_messages', 'engine 11 post_targets.deleted_at, bot_messages.self_approved and published_messages', 'engine 12 comment_hides.shown_at and shown_by', 'engine 13 message_replies.reminded_at']);
    expect(runSchemaSteps(d, [ENGINE_SCHEMA])).toEqual([]);
    expect(d.prepare('SELECT key, value FROM settings_state').all()).toEqual([{ key: 'kill_switch', value: 'off' }]);
    expect(tables(d)).toEqual(['alerts', 'bot_messages', 'comment_hides', 'comment_marks', 'comment_replies', 'comment_threads', 'comments', 'events', 'message_replies', 'message_reply_messages', 'messages', 'post_items', 'post_targets', 'posts', 'published_messages', 'reply_messages', 'schema_steps', 'settings_state']);
  });
});

describe('APR-02 schema step 3 on an existing database', () => {
  it('a database made with engine steps 1 and 2 and holding a post gets step 3 once; the post stays', () => {
    const dir = tempDir();
    const before = db(dir);
    runSchemaSteps(before, [{ ...ENGINE_SCHEMA, steps: ENGINE_SCHEMA.steps.slice(0, 2) }]);
    before.prepare("INSERT INTO posts (kind, revision, captions, image, created_at) VALUES ('tender', 1, '{}', 'x.png', '2026-11-27T05:00:00Z')").run();
    before.close();

    const d = db(dir);
    expect(runSchemaSteps(d, [ENGINE_SCHEMA])).toEqual(['engine 3 bot_messages', 'engine 4 stories: post_targets.format and posts.story_image', 'engine 5 posts.alt_text', 'engine 6 alerts', 'engine 7 comments, comment_threads and comment_marks', 'engine 8 comment_replies and reply_messages', 'engine 9 comment_hides', 'engine 10 messages, message_replies and message_reply_messages', 'engine 11 post_targets.deleted_at, bot_messages.self_approved and published_messages', 'engine 12 comment_hides.shown_at and shown_by', 'engine 13 message_replies.reminded_at']);
    expect(runSchemaSteps(d, [ENGINE_SCHEMA])).toEqual([]);
    expect(d.prepare('SELECT kind FROM posts').all()).toEqual([{ kind: 'tender' }]);
    const columns = (d.prepare('PRAGMA table_info(bot_messages)').all() as { name: string }[]).map((c) => c.name);
    expect(columns).toEqual(['id', 'post_id', 'revision', 'chat_id', 'message_id', 'sent_at', 'closed_at', 'self_approved']);
  });
});

describe('EXT-01 schema step 4 on an existing database (ADR-051)', () => {
  it('a database made with engine steps 1 to 3 gets step 4 once: its targets keep their IDs and all they had, and are posts', () => {
    const dir = tempDir();
    const before = db(dir);
    runSchemaSteps(before, [{ ...ENGINE_SCHEMA, steps: ENGINE_SCHEMA.steps.slice(0, 3) }]);
    before.prepare("INSERT INTO posts (id, kind, revision, captions, image, created_at) VALUES (7, 'tender', 2, '{}', 'x.png', '2026-11-27T05:00:00Z')").run();
    before
      .prepare(
        `INSERT INTO post_targets (id, post_id, platform, planned_at, state, approved_revision, approved_by, approved_at, external_id, attempts, last_error, screenshot)
         VALUES (31, 7, 'facebook', '2026-11-27T10:00', 'published', 2, 'admin', '2026-11-27T07:00:00Z', 'https://www.facebook.com/1', 2, NULL, 'shot.png')`,
      )
      .run();
    before.prepare("INSERT INTO post_targets (id, post_id, platform, planned_at, state) VALUES (32, 7, 'telegram', '2026-11-27T10:00', 'prepared')").run();
    before.prepare("INSERT INTO events (at, post_id, target_id, revision, source, action) VALUES ('2026-11-27T08:00:01Z', 7, 31, 2, 'scheduler', 'published')").run();
    before.close();

    const d = db(dir);
    expect(runSchemaSteps(d, [ENGINE_SCHEMA])).toEqual(['engine 4 stories: post_targets.format and posts.story_image', 'engine 5 posts.alt_text', 'engine 6 alerts', 'engine 7 comments, comment_threads and comment_marks', 'engine 8 comment_replies and reply_messages', 'engine 9 comment_hides', 'engine 10 messages, message_replies and message_reply_messages', 'engine 11 post_targets.deleted_at, bot_messages.self_approved and published_messages', 'engine 12 comment_hides.shown_at and shown_by', 'engine 13 message_replies.reminded_at']);
    expect(runSchemaSteps(d, [ENGINE_SCHEMA])).toEqual([]);
    expect(d.prepare('SELECT * FROM post_targets ORDER BY id').all()).toEqual([
      {
        id: 31,
        post_id: 7,
        platform: 'facebook',
        format: 'feed',
        planned_at: '2026-11-27T10:00',
        state: 'published',
        approved_revision: 2,
        approved_by: 'admin',
        approved_at: '2026-11-27T07:00:00Z',
        external_id: 'https://www.facebook.com/1',
        attempts: 2,
        last_error: null,
        screenshot: 'shot.png',
        deleted_at: null,
      },
      expect.objectContaining({ id: 32, platform: 'telegram', format: 'feed', state: 'prepared' }),
    ]);
    expect(d.prepare('SELECT story_image FROM posts').all()).toEqual([{ story_image: null }]);
    expect(d.prepare('SELECT target_id FROM events').all()).toEqual([{ target_id: 31 }]);
    expect(d.pragma('foreign_keys', { simple: true })).toBe(1);
    expect(d.pragma('foreign_key_check')).toEqual([]);
    expect(d.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'post_targets' AND name = 'post_targets_state'").all()).toHaveLength(1);

    // A story is a target beside its post on the same platform; never two of one, and nothing else.
    const target = d.prepare("INSERT INTO post_targets (post_id, platform, format, planned_at, state) VALUES (7, ?, ?, '2026-11-27T10:01', 'prepared')");
    target.run('facebook', 'story');
    expect(() => target.run('facebook', 'story')).toThrow(/UNIQUE/);
    expect(() => target.run('telegram', 'reel')).toThrow(/CHECK/);
  });

  it('a step that makes again a table others point at runs with foreign keys off, and is undone if it would break a reference', () => {
    const d = db();
    runSchemaSteps(d, [engine]);
    d.prepare('INSERT INTO a (id) VALUES (1)').run();
    d.prepare('INSERT INTO b (id, a_id) VALUES (1, 1)').run();
    const remake = (sql: string): SchemaOwner => ({ owner: 'engine', steps: [...engine.steps, { step: 3, name: 'a again', foreignKeysOff: true, sql }] });

    expect(() => runSchemaSteps(d, [remake('CREATE TABLE a_new (id INTEGER PRIMARY KEY); DROP TABLE a; ALTER TABLE a_new RENAME TO a;')])).toThrow(
      'engine step 3 "a again" failed: it would leave 1 broken reference',
    );
    expect(d.prepare('SELECT id FROM a').all()).toEqual([{ id: 1 }]);
    expect(recorded(d)).toHaveLength(2);
    expect(d.pragma('foreign_keys', { simple: true })).toBe(1);

    expect(runSchemaSteps(d, [remake('CREATE TABLE a_new (id INTEGER PRIMARY KEY); INSERT INTO a_new SELECT id FROM a; DROP TABLE a; ALTER TABLE a_new RENAME TO a;')])).toEqual([
      'engine 3 a again',
    ]);
    expect(d.prepare('SELECT a_id FROM b').all()).toEqual([{ a_id: 1 }]);
    expect(d.pragma('foreign_keys', { simple: true })).toBe(1);
  });
});

describe('CNT-14 schema step 5 on an existing database (ADR-053)', () => {
  it('a database made with engine steps 1 to 4 gets step 5 once: its posts stay, with no alt text', () => {
    const dir = tempDir();
    const before = db(dir);
    runSchemaSteps(before, [{ ...ENGINE_SCHEMA, steps: ENGINE_SCHEMA.steps.slice(0, 4) }]);
    before.prepare("INSERT INTO posts (id, kind, revision, captions, image, created_at) VALUES (7, 'tender', 2, '{}', 'x.png', '2026-11-27T05:00:00Z')").run();
    before.close();

    const d = db(dir);
    expect(runSchemaSteps(d, [ENGINE_SCHEMA])).toEqual(['engine 5 posts.alt_text', 'engine 6 alerts', 'engine 7 comments, comment_threads and comment_marks', 'engine 8 comment_replies and reply_messages', 'engine 9 comment_hides', 'engine 10 messages, message_replies and message_reply_messages', 'engine 11 post_targets.deleted_at, bot_messages.self_approved and published_messages', 'engine 12 comment_hides.shown_at and shown_by', 'engine 13 message_replies.reminded_at']);
    expect(runSchemaSteps(d, [ENGINE_SCHEMA])).toEqual([]);
    expect(d.prepare('SELECT id, image, alt_text FROM posts').all()).toEqual([{ id: 7, image: 'x.png', alt_text: null }]);
  });
});

describe('APR-11 schema step 6 on an existing database (ADR-070)', () => {
  it('a database made with engine steps 1 to 5 gets step 6 once: its posts stay, and the alerts table takes only the four states', () => {
    const dir = tempDir();
    const before = db(dir);
    runSchemaSteps(before, [{ ...ENGINE_SCHEMA, steps: ENGINE_SCHEMA.steps.slice(0, 5) }]);
    before.prepare("INSERT INTO posts (id, kind, revision, captions, image, created_at) VALUES (7, 'tender', 2, '{}', 'x.png', '2026-11-27T05:00:00Z')").run();
    before.close();

    const d = db(dir);
    expect(runSchemaSteps(d, [ENGINE_SCHEMA])).toEqual(['engine 6 alerts', 'engine 7 comments, comment_threads and comment_marks', 'engine 8 comment_replies and reply_messages', 'engine 9 comment_hides', 'engine 10 messages, message_replies and message_reply_messages', 'engine 11 post_targets.deleted_at, bot_messages.self_approved and published_messages', 'engine 12 comment_hides.shown_at and shown_by', 'engine 13 message_replies.reminded_at']);
    expect(runSchemaSteps(d, [ENGINE_SCHEMA])).toEqual([]);
    expect(d.prepare('SELECT id FROM posts').all()).toEqual([{ id: 7 }]);
    const add = d.prepare("INSERT INTO alerts (chat_id, text, happened_at, state) VALUES ('111', 'x', '2026-12-09T07:30:00Z', ?)");
    for (const state of ['waiting', 'sending', 'sent', 'unknown']) add.run(state);
    expect(() => add.run('lost')).toThrow(/CHECK constraint failed/);
  });
});

describe('ENG-03 schema step 9 on an existing database (ADR-080)', () => {
  it('ENG-03: a database made with engine steps 1 to 8 gets step 9 once: its comments stay, and a comment has one hide at most, in the four states', () => {
    const dir = tempDir();
    const before = db(dir);
    runSchemaSteps(before, [{ ...ENGINE_SCHEMA, steps: ENGINE_SCHEMA.steps.slice(0, 8) }]);
    before.prepare("INSERT INTO posts (id, kind, revision, captions, image, created_at) VALUES (7, 'tender', 2, '{}', 'x.png', '2026-11-27T05:00:00Z')").run();
    before.prepare("INSERT INTO post_targets (id, post_id, platform, planned_at, state) VALUES (3, 7, 'facebook', '2026-11-27T10:00', 'published')").run();
    before.prepare("INSERT INTO comments (id, platform, comment_id, target_id, post_id, text, created_at, kept_at, sort) VALUES (1, 'facebook', '2000002_1', 3, 7, 'x', '2026-11-27T10:10:00Z', '2026-11-27T10:12:00Z', 'spam'), (2, 'facebook', '2000002_2', 3, 7, 'y', '2026-11-27T10:10:00Z', '2026-11-27T10:12:00Z', 'negative')").run();
    before.close();

    const d = db(dir);
    expect(runSchemaSteps(d, [ENGINE_SCHEMA])).toEqual(['engine 9 comment_hides', 'engine 10 messages, message_replies and message_reply_messages', 'engine 11 post_targets.deleted_at, bot_messages.self_approved and published_messages', 'engine 12 comment_hides.shown_at and shown_by', 'engine 13 message_replies.reminded_at']);
    expect(runSchemaSteps(d, [ENGINE_SCHEMA])).toEqual([]);
    expect(d.prepare('SELECT id, sort FROM comments ORDER BY id').all()).toEqual([{ id: 1, sort: 'spam' }, { id: 2, sort: 'negative' }]);
    const add = d.prepare("INSERT INTO comment_hides (comment_id, state, made_at) VALUES (?, ?, '2026-11-27T10:15:00Z')");
    add.run(1, 'hidden');
    expect(() => add.run(1, 'waiting')).toThrow(/UNIQUE constraint failed/);
    expect(() => add.run(2, 'shown')).toThrow(/CHECK constraint failed/);
    for (const state of ['waiting', 'gone', 'failed']) d.prepare('UPDATE comment_hides SET state = ? WHERE comment_id = 1').run(state);
  });
});

describe('ENG-05 schema step 10 on an existing database (ADR-081)', () => {
  it('ENG-05: a database made with engine steps 1 to 9 gets step 10 once: a message is kept once by its platform ID and has one reply at most, `late` among its states', () => {
    const dir = tempDir();
    const before = db(dir);
    runSchemaSteps(before, [{ ...ENGINE_SCHEMA, steps: ENGINE_SCHEMA.steps.slice(0, 9) }]);
    before.close();

    const d = db(dir);
    expect(runSchemaSteps(d, [ENGINE_SCHEMA])).toEqual(['engine 10 messages, message_replies and message_reply_messages', 'engine 11 post_targets.deleted_at, bot_messages.self_approved and published_messages', 'engine 12 comment_hides.shown_at and shown_by', 'engine 13 message_replies.reminded_at']);
    expect(runSchemaSteps(d, [ENGINE_SCHEMA])).toEqual([]);
    const keep = d.prepare(
      "INSERT INTO messages (platform, message_id, conversation_id, sender_id, text, link, created_at, kept_at) VALUES ('facebook', ?, 't_1', '9001', 'x', 'https://business.facebook.test/inbox', '2026-11-27T10:10:00Z', '2026-11-27T10:12:00Z')",
    );
    keep.run('m_1');
    expect(() => keep.run('m_1')).toThrow(/UNIQUE constraint failed/);
    const add = d.prepare("INSERT INTO message_replies (message_id, state, made_at) VALUES (1, ?, '2026-11-27T10:15:00Z')");
    add.run('late');
    expect(() => add.run('waiting')).toThrow(/UNIQUE constraint failed/);
    expect(() => d.prepare("INSERT INTO message_replies (message_id, state, made_at) VALUES (1, 'lost', 'x')").run()).toThrow(/CHECK constraint failed/);
  });
});

describe('APR-15 schema step 11 on an existing database (ADR-082)', () => {
  it('APR-15: a database made with engine steps 1 to 10 gets step 11 once: targets are not deleted, bot messages not self-approved, and a post has one published message per chat', () => {
    const dir = tempDir();
    const before = db(dir);
    runSchemaSteps(before, [{ ...ENGINE_SCHEMA, steps: ENGINE_SCHEMA.steps.slice(0, 10) }]);
    before.exec("INSERT INTO posts (id, kind, captions, image, created_at) VALUES (7, 'tender', '{}', 'x.png', '2026-11-27T10:00:00Z')");
    before.exec("INSERT INTO post_targets (id, post_id, platform, planned_at, state) VALUES (1, 7, 'telegram', '2026-11-27T12:00:00Z', 'published')");
    before.exec("INSERT INTO bot_messages (post_id, chat_id, message_id, revision, sent_at) VALUES (7, '111', 5, 1, '2026-11-27T10:05:00Z')");
    before.close();

    const d = db(dir);
    expect(runSchemaSteps(d, [ENGINE_SCHEMA])).toEqual(['engine 11 post_targets.deleted_at, bot_messages.self_approved and published_messages', 'engine 12 comment_hides.shown_at and shown_by', 'engine 13 message_replies.reminded_at']);
    expect(runSchemaSteps(d, [ENGINE_SCHEMA])).toEqual([]);
    expect(d.prepare('SELECT id, deleted_at FROM post_targets').all()).toEqual([{ id: 1, deleted_at: null }]);
    expect(d.prepare('SELECT post_id, self_approved FROM bot_messages').all()).toEqual([{ post_id: 7, self_approved: 0 }]);
    const add = d.prepare("INSERT INTO published_messages (post_id, chat_id, made_at) VALUES (7, ?, '2026-11-27T12:01:00Z')");
    add.run('111');
    add.run('222');
    expect(() => add.run('111')).toThrow(/UNIQUE constraint failed/);
    expect(d.prepare("SELECT pending, message_id FROM published_messages WHERE chat_id = '111'").get()).toEqual({ pending: 1, message_id: null });
  });
});

describe('ENG-06 schema step 12 on an existing database (ADR-084)', () => {
  it('ENG-06: a database made with engine steps 1 to 11 gets step 12 once: its hides stay, none shown again', () => {
    const dir = tempDir();
    const before = db(dir);
    runSchemaSteps(before, [{ ...ENGINE_SCHEMA, steps: ENGINE_SCHEMA.steps.slice(0, 11) }]);
    before.exec("INSERT INTO posts (id, kind, captions, image, created_at) VALUES (7, 'tender', '{}', 'x.png', '2026-11-27T10:00:00Z')");
    before.exec("INSERT INTO post_targets (id, post_id, platform, planned_at, state) VALUES (1, 7, 'facebook', '2026-11-27T12:00:00Z', 'published')");
    before.exec(
      "INSERT INTO comments (id, platform, comment_id, target_id, post_id, text, created_at, kept_at, sort) VALUES (3, 'facebook', 'c1', 1, 7, 'x', '2026-11-27T13:00:00Z', '2026-11-27T13:01:00Z', 'spam')",
    );
    before.exec("INSERT INTO comment_hides (comment_id, state, made_at, done_at) VALUES (3, 'hidden', '2026-11-27T13:02:00Z', '2026-11-27T13:02:00Z')");
    before.close();

    const d = db(dir);
    expect(runSchemaSteps(d, [ENGINE_SCHEMA])).toEqual(['engine 12 comment_hides.shown_at and shown_by', 'engine 13 message_replies.reminded_at']);
    expect(runSchemaSteps(d, [ENGINE_SCHEMA])).toEqual([]);
    expect(d.prepare('SELECT comment_id, state, shown_at, shown_by FROM comment_hides').all()).toEqual([{ comment_id: 3, state: 'hidden', shown_at: null, shown_by: null }]);
  });
});

describe('ENG-08 schema step 13 on an existing database (ADR-097)', () => {
  it('ENG-08: a database made with engine steps 1 to 12 gets step 13 once: its message replies stay, none reminded', () => {
    const dir = tempDir();
    const before = db(dir);
    runSchemaSteps(before, [{ ...ENGINE_SCHEMA, steps: ENGINE_SCHEMA.steps.slice(0, 12) }]);
    before.exec(
      "INSERT INTO messages (id, platform, message_id, conversation_id, sender_id, text, link, created_at, kept_at) VALUES (1, 'facebook', 'm_1', 't_1', '9001', 'x', 'https://business.facebook.test/inbox', '2026-11-27T10:10:00Z', '2026-11-27T10:12:00Z')",
    );
    before.exec("INSERT INTO message_replies (message_id, kind, state, text, made_at) VALUES (1, 'ai', 'waiting', 'y', '2026-11-27T10:13:00Z')");
    before.close();

    const d = db(dir);
    expect(runSchemaSteps(d, [ENGINE_SCHEMA])).toEqual(['engine 13 message_replies.reminded_at']);
    expect(runSchemaSteps(d, [ENGINE_SCHEMA])).toEqual([]);
    expect(d.prepare('SELECT message_id, state, text, reminded_at FROM message_replies').all()).toEqual([{ message_id: 1, state: 'waiting', text: 'y', reminded_at: null }]);
  });
});
