import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { backupWarning, ConfigError, TIMEZONE, loadConfig } from './config.ts';
import { createLogger, type Logger } from './log.ts';
import { BOARD_HOST } from './engine/board/server.ts';
import { ENGINE_SCHEMA } from './engine/db/steps.ts';
import { type Program, StartError, startProgram } from './program.ts';
import { RESTORE_ITEMS } from './tenders/restore-items.ts';
import { actionsByKind, ARCHIVE_KIND, type ArchivePost, createArchivePost } from './tenders/archive-post.ts';
import { createFacebookPublisher } from './engine/publish/facebook.ts';
import { createInstagramPublisher } from './engine/publish/instagram.ts';
import { createBrowser, openProfile, profileDir } from './engine/publish/browser.ts';
import { createLinkedInPublisher, LINKEDIN_SITE } from './engine/publish/linkedin.ts';
import { createWhatsAppPublisher, WHATSAPP_SITE } from './engine/publish/whatsapp.ts';
import { createTelegramPublisher } from './engine/publish/telegram.ts';
import { createDayPosts, DAY_POSTS_JOB, DAY_POSTS_PATTERN, DIGEST_KIND, type DayPosts } from './tenders/day-posts.ts';
import { TENDERS_SCHEMA } from './tenders/db/steps.ts';
import { TENDER_KINDS } from './tenders/kinds.ts';
import { LIBRARY_DIR } from './tenders/render/check-images.ts';
import { createDesigns } from './tenders/render/designs.ts';
import { createGeneratedImages, openAiImages } from './tenders/render/generated-images.ts';
import { openAiText, programCaptions, TextApiError } from './tenders/content/ai-captions.ts';
import { aiSorter, SortUnavailable } from './engine/comments/sort.ts';
import type { Db } from './engine/db/database.ts';
import { libraryWarning } from './tenders/render/sector-images.ts';
import { ownTenderLinks, tenderMessageReplies, tenderReplies } from './tenders/replies.ts';
import { createLessonPost, LESSON_KIND, type LessonPost } from './tenders/lesson-post.ts';
import { createClicksPage } from './tenders/clicks-page.ts';
import { getClicks } from './tenders/site/client.ts';
import { createDailyFetch, FETCH_JOB, lastFetchNote, REQUEST_TIMEOUT_MS } from './tenders/site/daily-fetch.ts';
import { createWeeklyReport } from './tenders/weekly-report.ts';

// Every time in the program is Cairo time; set before any Date is made.
process.env.TZ = TIMEZONE;

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envFile = path.join(rootDir, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

const { version } = JSON.parse(readFileSync(path.join(rootDir, 'package.json'), 'utf8')) as { version: string };

// Run hidden by Task Scheduler there is no console to read: a reason that stops the start is kept in a log file.
const fallbackLog = () => createLogger(path.join(rootDir, 'data'));

let config;
try {
  config = loadConfig(process.env, rootDir);
} catch (err) {
  if (err instanceof ConfigError) {
    fallbackLog().error(err.message);
    process.exit(1);
  }
  throw err;
}

let log: Logger;
try {
  log = createLogger(config.dataDir);
} catch (err) {
  fallbackLog().error(`The log folder could not be made in ${config.dataDir}: ${(err as Error).message}`);
  process.exit(1);
}

// Said before the start's copy is made (ADR-028).
for (const line of config.ignored) log.warn(line);
const sameDisk = backupWarning(config);
if (sameDisk) log.warn(sameDisk);

let program: Program;
// A range's clicks from the site (EXT-06, ADR-063), never from its database: for the weekly report and the board's clicks page.
const siteClicks = ({ from, until }: { from: string; until: string }) => getClicks({ baseUrl: config.siteApiUrl, secret: config.socialApiSecret, timeoutMs: REQUEST_TIMEOUT_MS, fetchFn: fetch, from, to: until });
// What the comments are sorted with (ENG-01): OpenAI's text API, with the page named so the AI knows the posts.
const COMMENTS_ABOUT = '«مناقصات مصر» (Tender Egypt), a site of tender alerts in Egypt that posts new public tenders, the archive and tips on taking part';
const commentText = config.comments.sort && openAiText(config.comments.sort);
// A link to a tender page of the site is never spam by itself (ENG-07): the sorter reads it as one neutral word.
const commentSorter = commentText
  ? (db: Db) =>
      aiSorter(
        async (instructions, input) => {
          try {
            return await commentText.write(instructions, input);
          } catch (err) {
            // OpenAI not answering counts no try against the comment (ADR-078).
            throw err instanceof TextApiError && err.unavailable ? new SortUnavailable(err.message) : err;
          }
        },
        COMMENTS_ABOUT,
        ownTenderLinks(db),
      )
  : undefined;
// The program's browser profile, shared by the browser publishers so it opens in one place at a time (ADR-040).
const browser = createBrowser((options) => openProfile(profileDir(config.dataDir), options), log);
// The board opens the same browser on the screen, on the page each browser platform is published from (PUB-11, ADR-091).
const browserSites = [
  ...(config.linkedin ? [{ platform: 'linkedin' as const, url: `${LINKEDIN_SITE}/company/${config.linkedin.pageId}/admin/page-posts/published/` }] : []),
  ...(config.whatsapp ? [{ platform: 'whatsapp' as const, url: WHATSAPP_SITE }] : []),
];
// Made with the posts, so the board and the bot have its "swap" and "new image" from the start (CNT-10).
let dayPosts: DayPosts | undefined;
let archivePost: ArchivePost | undefined;
let lessonPost: LessonPost | undefined;
try {
  program = await startProgram({
    dataDir: config.dataDir,
    boardPort: config.boardPort,
    version,
    log,
    schema: [ENGINE_SCHEMA, TENDERS_SCHEMA],
    kinds: TENDER_KINDS,
    actions: ({ db, posts }) => {
      // Each post's own image from OpenAI (CNT-09); without a key every post takes a library image.
      const images = config.images && createGeneratedImages({ db, dataDir: config.dataDir, log, api: openAiImages(config.images), perDay: config.images.perDay });
      // Each post's design: POST_DESIGN's, or the three in turn (CNT-15, ADR-060).
      const designs = createDesigns(db, config.postDesign);
      // The captions' opening from OpenAI with CAPTION_MODE=ai (CNT-17, ADR-062); without a key, the template's. Made in
      // either mode, so the board still marks a post the AI wrote after a switch to the template (RV66-12, RV67-06).
      const captions = programCaptions(config, db, log);
      dayPosts = createDayPosts({ db, posts, log, dataDir: config.dataDir, rules: config, designs, imageMode: config.imageMode, captionMode: config.captionMode, captions, ...(images ? { images } : {}) });
      // The archive post (CNT-08) alerts and offers through the program, which exists before its first check.
      archivePost = createArchivePost({
        db,
        posts,
        log,
        alert: (message) => program.alert(message),
        onPosted: () => void program.bot?.offer(),
        dataDir: config.dataDir,
        siteApiUrl: config.siteApiUrl,
        secret: config.socialApiSecret,
        rules: config.archive,
        follow: config.follow,
        designs,
      });
      // The weekly educational post (EXT-04), from the fixed library.
      lessonPost = createLessonPost({
        db,
        posts,
        log,
        alert: (message) => program.alert(message),
        onPosted: () => void program.bot?.offer(),
        dataDir: config.dataDir,
        rules: config.education,
        follow: config.follow,
        designs,
      });
      // The board's status bar names the last fetch (APR-05).
      const byKind = { [ARCHIVE_KIND]: archivePost.actions, [DIGEST_KIND]: dayPosts.digestActions, [LESSON_KIND]: lessonPost.actions };
      return { ...actionsByKind(byKind, dayPosts.actions), status: () => [lastFetchNote(db)] };
    },
    telegram: config.telegram ?? undefined,
    killSwitch: config.killSwitch,
    // APPROVAL=off (APR-15, ADR-073): a post with a full AI image still waits for the admin (ADR-077). The day posts are
    // made with the program's actions, before its first run; a post asked about before then waits too.
    approval: {
      on: config.approval,
      holds: (post) => {
        if (!dayPosts) throw new Error('the day posts are not ready yet');
        return dayPosts.holds(post);
      },
    },
    // How many a platform may post on one Cairo day, the archive post included (PUB-04, ADR-039).
    dailyLimits: config.dailyLimits,
    backup: config.backup,
    // A post recorded on the restore page is built on tenders, by their IDs, so they count as posted (ENV-06, CNT-01).
    restoreItems: RESTORE_ITEMS,
    // The history page finds every post a tender, or a day's archive, was in, by the same IDs (APR-06).
    searchLabel: 'رقم المناقصة أو يوم الأرشيف',
    // The clicks on every tracked link per platform, design and sector, read from the site when it opens (EXT-07, ADR-071).
    pages: ({ db, posts }) => [createClicksPage({ db, posts, log, clicks: siteClicks })],
    // The channel (PUB-01): the approval bot's token, the bot an admin there with posting rights only.
    publishers: {
      ...(config.telegram?.channel ? { telegram: createTelegramPublisher({ token: config.telegram.token, channel: config.telegram.channel }) } : {}),
      // The page (PUB-02): a published photo at the post's time, nothing scheduled inside Facebook (ADR-015).
      ...(config.facebook ? { facebook: createFacebookPublisher(config.facebook) } : {}),
      // The account (PUB-03): its image from an unpublished photo of the page, with the page's token (ADR-006).
      ...(config.facebook && config.instagram ? { instagram: createInstagramPublisher({ ...config.facebook, accountId: config.instagram.accountId }) } : {}),
      // The company page (PUB-04): through the program's browser, off the screen, one post at a time (ADR-040, ADR-042).
      ...(config.linkedin ? { linkedin: createLinkedInPublisher({ browser, pageId: config.linkedin.pageId, screenshotDir: path.join(config.dataDir, 'screenshots'), log }) } : {}),
      // The channel (PUB-05): the same browser, so a LinkedIn and a WhatsApp post due together wait in turn (ADR-042).
      ...(config.whatsapp ? { whatsapp: createWhatsAppPublisher({ browser, channel: config.whatsapp.channel, screenshotDir: path.join(config.dataDir, 'screenshots'), log }) } : {}),
    },
    ...(browserSites.length > 0 ? { browser: { sites: browserSites, window: browser } } : {}),
    // The comments on the posts (ENG-01, ADR-078): Telegram's through the bot, Facebook's and Instagram's with the page's
    // token, every few minutes; sorted by OpenAI when a key is set. LinkedIn's through the program's browser (ENG-04).
    comments:
      config.comments.everyMinutes === 0
        ? undefined
        : {
            everyMinutes: config.comments.everyMinutes,
            telegramChannel: config.telegram?.channel ?? undefined,
            facebook: config.facebook ?? undefined,
            instagram: config.facebook && config.instagram ? { ...config.facebook, accountId: config.instagram.accountId } : undefined,
            // The same browser as the publishers: a read waits for a post due, and the other way round (ADR-083).
            linkedin: config.linkedin
              ? { browser, pageId: config.linkedin.pageId, screenshotDir: path.join(config.dataDir, 'screenshots'), perDay: config.comments.linkedinPerDay, readsPerDay: config.comments.linkedinReadsPerDay, checkEvery: config.comments.everyMinutes }
              : undefined,
            sorter: commentSorter,
            // The replies to the questions and thanks (ENG-02, ADR-079): a question's from the post's tender, with the
            // same model; none without a key, since no comment is sorted then.
            replies: commentText
              ? {
                  writer: (db) => tenderReplies({ db, text: commentText, entityNameMode: config.entityNameMode }),
                  approval: config.comments.replies.approval,
                  perDay: config.comments.replies.perDay,
                  // The messages to the page and the account (ENG-05, ADR-081): a question's from the tenders it links to.
                  messages: (db) => tenderMessageReplies({ db, text: commentText, entityNameMode: config.entityNameMode }),
                }
              : undefined,
          },
  });
} catch (err) {
  if (!(err instanceof StartError)) throw err;
  log.error(err.message);
  process.exit(1);
}

log.info(`TenderShare ${version} started; board on http://${BOARD_HOST}:${config.boardPort}; site API ${config.siteApiUrl}`);

// Which approval the posts take is said at every start (APR-15).
if (config.approval) log.info("Posts wait for the admin's approval (APPROVAL=on)");
else log.warn('Posts are approved by the program itself and go out at their time; the admin gets each once out, with a delete button (APPROVAL=off)');

if (!config.telegram) log.warn('TELEGRAM_BOT_TOKEN is not set: the approval bot is off and alerts go to the log only');
else if (config.telegram.chatIds.length === 0) {
  log.warn('TELEGRAM_CHAT_IDS is empty: the bot answers no chat. Send it /start, read your chat ID in the log, put it in TELEGRAM_CHAT_IDS and start again');
}

if (!config.telegram?.channel) log.warn('TELEGRAM_CHANNEL is not set: approved posts are not published on Telegram, and are missed an hour after their time');
else log.info(`Telegram posts go to ${config.telegram.channel}`);

if (!config.facebook) log.warn('FACEBOOK_PAGE_ID is not set: approved posts are not published on Facebook, and are missed an hour after their time');
else log.info(`Facebook posts go to page ${config.facebook.pageId} (Graph API ${config.facebook.version})`);

if (!config.instagram) log.warn('INSTAGRAM_ACCOUNT_ID is not set: approved posts are not published on Instagram, and are missed an hour after their time');
else log.info(`Instagram posts go to account ${config.instagram.accountId}`);

if (!config.linkedin) log.warn('LINKEDIN_PAGE_ID is not set: approved posts are not published on LinkedIn, and are missed an hour after their time');
else log.info(`LinkedIn posts go to company page ${config.linkedin.pageId} through the program's browser`);

if (!config.whatsapp) log.warn('WHATSAPP_CHANNEL is not set: approved posts are not published on WhatsApp, and are missed an hour after their time');
else log.info(`WhatsApp posts go to channel "${config.whatsapp.channel}" through the program's browser`);

if (!config.images) log.warn('OPENAI_API_KEY is not set (or OPENAI_IMAGES_PER_DAY is 0): every post takes a sector library image');
else log.info(`Post images from OpenAI: ${config.images.model}, ${config.images.quality} quality, at most ${config.images.perDay} a day`);
if (config.captionMode === 'ai' && !config.captions) log.warn("CAPTION_MODE is ai but OPENAI_API_KEY is not set (or OPENAI_CAPTIONS_PER_DAY is 0): every caption is the template's");
else if (config.captionMode === 'ai') log.info(`Tender captions written by OpenAI: ${config.captions!.model}, at most ${config.captions!.perDay} a day; the template's when it fails a check`);

const commentPlatforms = [config.telegram?.channel && 'Telegram', config.facebook && 'Facebook', config.facebook && config.instagram && 'Instagram', config.linkedin && 'LinkedIn'].filter(Boolean);
if (config.comments.everyMinutes === 0) log.info('COMMENTS_EVERY_MINUTES is 0: no comments are read');
else if (commentPlatforms.length > 0) {
  log.info(`Comments read every ${config.comments.everyMinutes} minutes on ${commentPlatforms.join(', ')}`);
  if (config.linkedin) {
    const cap = config.comments.linkedinPerDay;
    const reads = config.comments.linkedinReadsPerDay;
    // LinkedIn's in the browser (ENG-04, ADR-083): a few reads a day at random times (ENG-09, ADR-092), and the actions there capped.
    log.info(`${reads === 0 ? "LinkedIn's comments are not read (LINKEDIN_COMMENT_READS_PER_DAY is 0)" : `LinkedIn's comments read in the program's browser ${reads === 1 ? 'once' : `${reads} times`} a day, at random times from 10:00 to 22:00 (LINKEDIN_COMMENT_READS_PER_DAY)`}; ${cap === 0 ? 'no replies or deletes there (LINKEDIN_ACTIONS_PER_DAY is 0)' : `at most ${cap} replies and deletes there a day (LINKEDIN_ACTIONS_PER_DAY)`}`);
  }
  if (!config.comments.sort) log.warn('OPENAI_API_KEY is not set: the comments are kept unsorted and get no replies');
  else {
    log.info(`Comments sorted by OpenAI: ${config.comments.sort.model}`);
    const { approval, perDay } = config.comments.replies;
    // Which approval the replies take is said at every start (ADR-079).
    if (approval) log.info('Replies to comments wait for the admin\'s approval on Telegram (REPLY_APPROVAL=on)');
    else log.warn('Replies to comments go at once, without approval; the admin gets each with a delete button (REPLY_APPROVAL=off)');
    log.info(perDay === 0 ? 'OPENAI_REPLIES_PER_DAY is 0: every question goes to the admin' : `The AI answers at most ${perDay} questions a day (OPENAI_REPLIES_PER_DAY); the rest go to the admin`);
    // A sent message cannot be deleted, so its reply always waits for the press (ADR-081).
    if (config.facebook) log.info(`Messages read on ${config.instagram ? 'Facebook and Instagram' : 'Facebook'}; their replies always wait for the admin's approval`);
  }
}

// The tender idea's jobs (SRC-04); their alerts go where the program's go (the log, and the bot's chats).
const alert = program.alert;
const dailyFetch = createDailyFetch({ db: program.db, siteApiUrl: config.siteApiUrl, secret: config.socialApiSecret, log, alert, paid: config.paidEvery > 0 });
const days = dayPosts!;
// The day's posts are made once its fetch succeeds (CNT-10). A failure is logged each time and told once a day; the
// job tries again every 15 minutes while it lasts (RV20-02), and does nothing once the day is done.
let failedDay = '';
const prepareDay = async () => {
  try {
    await days.prepare();
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    log.error(`Today's posts could not be made; trying again within 15 minutes: ${why}`);
    const day = new Date().toDateString();
    if (failedDay !== day) alert(`بوستات النهارده ماتعملتش، وهحاول تاني كل ربع ساعة: ${why}`);
    failedDay = day;
  }
};
program.scheduler.add({
  ...dailyFetch.job,
  run: async () => {
    if ((await dailyFetch.run()).outcome === 'ok') await prepareDay();
  },
});
// A fetch that failed for no answer is tried again every 30 minutes until 21:30, and its posts made once it works (SRC-10).
program.scheduler.add({
  ...dailyFetch.retryJob,
  run: async () => {
    if ((await dailyFetch.retry())?.outcome === 'ok') await prepareDay();
  },
});
program.scheduler.add({ name: DAY_POSTS_JOB, pattern: DAY_POSTS_PATTERN, run: prepareDay });
if (dailyFetch.dueAtStart()) {
  log.info("Today's fetch is not done and 07:00 has passed: fetching now");
  void program.scheduler.runNow(FETCH_JOB);
} else {
  // Today was fetched before a stop that came ahead of its posts: they are made now.
  void prepareDay();
}
// The posts take their images from here (CNT-04); until it is complete, say so once at start.
// The archive post (CNT-08, CNT-21): every hour from ARCHIVE_FROM, and now, for yesterday's and today's archives still waiting.
const archive = archivePost!;
program.scheduler.add(archive.job);
void archive.check().catch((err: unknown) => log.error(`Today's archive could not be checked: ${err instanceof Error ? err.message : String(err)}`));
// Last week's report to the admin's chats (EXT-02, ADR-056): Sunday at 10:00, and now if one is due and not sent.
const weeklyReport = createWeeklyReport({
  db: program.db,
  posts: program.posts,
  log,
  tell: program.tell,
  clicks: siteClicks,
});
program.scheduler.add(weeklyReport.job);
void weeklyReport.check().catch((err: unknown) => log.error(`The weekly report could not be checked: ${err instanceof Error ? err.message : String(err)}`));
// The weekly educational post (EXT-04, ADR-057): on the hour on its weekday, and now if the program starts on it.
const lessons = lessonPost!;
if (config.education.platforms.length === 0) log.info('EDUCATION_PLATFORMS is none: no educational posts');
else if (config.education.dailyCost === null) log.info('EDUCATION_DAILY_COST is not set: the library posts that say the cost a day are left out');
program.scheduler.add(lessons.job);
void lessons.check().catch((err: unknown) => log.error(`This week's educational post could not be checked: ${err instanceof Error ? err.message : String(err)}`));

const imageWarning = libraryWarning(LIBRARY_DIR);
if (imageWarning) log.warn(imageWarning);

const stop = async (signal: string) => {
  log.info(`Stopping (${signal})`);
  dailyFetch.stop();
  archive.stop();
  await program.stop();
  process.exit(0);
};
process.once('SIGINT', () => void stop('SIGINT'));
process.once('SIGTERM', () => void stop('SIGTERM'));
