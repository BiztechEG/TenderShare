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
    {
      step: 4,
      name: 'prepared_days, swapped_out and rendered_images',
      // A Cairo day whose posts were made after its fetch (CNT-10), written with them: a day is prepared once.
      // A tender the admin swapped out of a post is never picked again, as one already in a post is not.
      // Each post image made, with the tender as it was drawn and the library image it shows: a new image is drawn
      // from the same record as the post's captions, never a later fetch, and never shows the same library image (RV20-03).
      sql: `CREATE TABLE rendered_images (
        file TEXT PRIMARY KEY,
        tender_id INTEGER NOT NULL,
        record TEXT NOT NULL,
        library_image TEXT,
        rendered_at TEXT NOT NULL
      );
      CREATE TABLE prepared_days (
        day TEXT PRIMARY KEY,
        prepared_at TEXT NOT NULL,
        post_count INTEGER NOT NULL
      );
      CREATE TABLE swapped_out (
        tender_id INTEGER PRIMARY KEY,
        post_id INTEGER NOT NULL,
        swapped_at TEXT NOT NULL
      );`,
    },
    {
      step: 5,
      name: 'tenders.site_rank',
      // A paid tender's place in the last paid fetch: the site orders them by a deposit it does not send (CNT-07,
      // ADR-007). Null for a free tender, and for a paid one the last fetch did not return.
      sql: 'ALTER TABLE tenders ADD COLUMN site_rank INTEGER',
    },
    {
      step: 6,
      name: 'archives',
      // What came of a Cairo day's archive post (CNT-08): written once, so a day's archive is posted at most once.
      // `record` is the archive as the endpoint sent it, JSON; null when none came by the end of the window.
      sql: `CREATE TABLE archives (
        day TEXT PRIMARY KEY,
        outcome TEXT NOT NULL CHECK (outcome IN ('posted', 'too_few', 'missing')),
        tender_count INTEGER,
        record TEXT,
        post_id INTEGER,
        reason TEXT,
        at TEXT NOT NULL
      );`,
    },
    {
      step: 7,
      name: 'generated_images and rendered_images.generated_image, fallback',
      // Each image the image API made, on the Cairo day it was made: the daily cap counts them (CNT-09, ADR-026). A
      // request that timed out has a row with no file, as OpenAI may have made and billed it (RV23-04).
      // A post image shows a generated image or a library one; `fallback` says why it is not generated (`off`, `cap`
      // or `failed`), so the board can say so.
      sql: `CREATE TABLE generated_images (
        id INTEGER PRIMARY KEY,
        day TEXT NOT NULL,
        tender_id INTEGER NOT NULL,
        file TEXT,
        made_at TEXT NOT NULL
      );
      CREATE INDEX generated_images_day ON generated_images (day);
      ALTER TABLE rendered_images ADD COLUMN generated_image TEXT;
      ALTER TABLE rendered_images ADD COLUMN fallback TEXT CHECK (fallback IN ('off', 'cap', 'failed'));`,
    },
    {
      step: 8,
      name: 'weekly_reports',
      // Each week's report (EXT-02, ADR-056), by its Sunday (YYYY-MM-DD, Cairo), so a week is sent once; the week
      // the program first starts in is `skipped`, as it has no week of posts behind it to report.
      sql: `CREATE TABLE weekly_reports (
        week TEXT PRIMARY KEY,
        outcome TEXT NOT NULL CHECK (outcome IN ('sent', 'skipped')),
        at TEXT NOT NULL
      );`,
    },
    {
      step: 9,
      name: 'lesson_weeks',
      // Each educational post's weekday (EXT-04, ADR-057), by its Cairo day, so a week gets one at most: `posted` with
      // its lesson and post, or `missed` with why. The next post takes the lesson after the last posted one.
      sql: `CREATE TABLE lesson_weeks (
        day TEXT PRIMARY KEY,
        outcome TEXT NOT NULL CHECK (outcome IN ('posted', 'missed')),
        lesson TEXT,
        post_id INTEGER,
        reason TEXT,
        at TEXT NOT NULL
      );`,
    },
    {
      step: 10,
      name: 'post_designs',
      // Each post image's design (CNT-15, ADR-060), by its file, and its post once saved: the board shows it, and a
      // swap or a new image keeps its post's, after the admin's own image too (RV63-02). `turn` is 1 for a new post's
      // design, recorded with the post (RV63-01); archive and lesson posts take the one after their family's last.
      sql: `CREATE TABLE post_designs (
        file TEXT PRIMARY KEY,
        design TEXT NOT NULL CHECK (design IN ('a', 'b', 'c')),
        family TEXT NOT NULL CHECK (family IN ('tender', 'archive', 'lesson')),
        turn INTEGER NOT NULL CHECK (turn IN (0, 1)),
        post_id INTEGER,
        at TEXT NOT NULL
      );`,
    },
    {
      step: 11,
      name: 'rendered_images.image_mode',
      // What made each post image (CNT-16, ADR-059): `full` (all of it by the image API), `scene` (the API's scene under
      // the design's text) or `template` (the design with a library image, by the setting or as the fallback). An image
      // made before CNT-16 takes it from what it shows: the AI's scene, else a library image (RV65-03).
      sql: `ALTER TABLE rendered_images ADD COLUMN image_mode TEXT CHECK (image_mode IN ('full', 'scene', 'template'));
      UPDATE rendered_images SET image_mode = CASE WHEN generated_image IS NOT NULL THEN 'scene' ELSE 'template' END;`,
    },
    {
      step: 12,
      name: 'caption_openings',
      // Each tender caption's opening with CAPTION_MODE=ai (CNT-17, ADR-062), one row an outcome: the AI's lines (a JSON
      // array), or the template's and why (a refused one's failed check too). `asked` rows were asked of the text API,
      // with `input`, and count in the day's cap; a tender has one at most, recorded before it is sent (RV66-08). A
      // tender's last row is its opening; the board says which wrote its caption.
      sql: `CREATE TABLE caption_openings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tender_id INTEGER NOT NULL,
        day TEXT NOT NULL,
        asked INTEGER NOT NULL CHECK (asked IN (0, 1)),
        opening TEXT,
        fallback TEXT CHECK (fallback IN ('off', 'cap', 'failed', 'rejected', 'long', 'changed')),
        reason TEXT,
        failed_check TEXT,
        input TEXT,
        model TEXT,
        made_at TEXT NOT NULL,
        CHECK ((opening IS NULL) <> (fallback IS NULL))
      );
      CREATE INDEX caption_openings_tender ON caption_openings (tender_id, id);
      CREATE INDEX caption_openings_day ON caption_openings (day, asked);`,
    },
  ],
};
