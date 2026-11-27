import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ConfigError, TIMEZONE, loadConfig } from './config.ts';
import { createLogger, type Logger } from './log.ts';
import { BOARD_HOST } from './engine/board/server.ts';
import { ENGINE_SCHEMA } from './engine/db/steps.ts';
import { type Program, StartError, startProgram } from './program.ts';
import { createDayPosts, type DayPosts } from './tenders/day-posts.ts';
import { TENDERS_SCHEMA } from './tenders/db/steps.ts';
import { TENDER_KINDS } from './tenders/kinds.ts';
import { LIBRARY_DIR } from './tenders/render/check-images.ts';
import { libraryWarning } from './tenders/render/sector-images.ts';
import { createDailyFetch, FETCH_JOB } from './tenders/site/daily-fetch.ts';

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

let program: Program;
// Made with the posts, so the board and the bot have its "swap" and "new image" from the start (CNT-10).
let dayPosts: DayPosts | undefined;
try {
  program = await startProgram({
    dataDir: config.dataDir,
    boardPort: config.boardPort,
    version,
    log,
    schema: [ENGINE_SCHEMA, TENDERS_SCHEMA],
    kinds: TENDER_KINDS,
    actions: ({ db, posts }) => {
      dayPosts = createDayPosts({ db, posts, log, dataDir: config.dataDir, rules: config });
      return dayPosts.actions;
    },
    telegram: config.telegram ?? undefined,
  });
} catch (err) {
  if (!(err instanceof StartError)) throw err;
  log.error(err.message);
  process.exit(1);
}

log.info(`TenderShare ${version} started; board on http://${BOARD_HOST}:${config.boardPort}; site API ${config.siteApiUrl}`);

if (!config.telegram) log.warn('TELEGRAM_BOT_TOKEN is not set: the approval bot is off and alerts go to the log only');
else if (config.telegram.chatIds.length === 0) {
  log.warn('TELEGRAM_CHAT_IDS is empty: the bot answers no chat. Send it /start, read your chat ID in the log, put it in TELEGRAM_CHAT_IDS and start again');
}

// The tender idea's jobs (SRC-04); their alerts go where the program's go (the log, and the bot's chats).
const alert = program.alert;
const dailyFetch = createDailyFetch({ db: program.db, siteApiUrl: config.siteApiUrl, secret: config.socialApiSecret, log, alert });
const days = dayPosts!;
// The day's posts are made once its fetch succeeds (CNT-10); a failure is told and tried again at the next start.
const prepareDay = async () => {
  try {
    await days.prepare();
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    log.error(`Today's posts could not be made: ${why}`);
    alert(`بوستات النهارده ماتعملتش: ${why}`);
  }
};
program.scheduler.add({
  ...dailyFetch.job,
  run: async () => {
    if ((await dailyFetch.run()).outcome === 'ok') await prepareDay();
  },
});
if (dailyFetch.dueAtStart()) {
  log.info('No fetch has succeeded today and 07:00 has passed: fetching now');
  void program.scheduler.runNow(FETCH_JOB);
} else {
  // Today was fetched before a stop that came ahead of its posts: they are made now.
  void prepareDay();
}
// The posts take their images from here (CNT-04); until it is complete, say so once at start.
const imageWarning = libraryWarning(LIBRARY_DIR);
if (imageWarning) log.warn(imageWarning);

const stop = async (signal: string) => {
  log.info(`Stopping (${signal})`);
  dailyFetch.stop();
  await program.stop();
  process.exit(0);
};
process.once('SIGINT', () => void stop('SIGINT'));
process.once('SIGTERM', () => void stop('SIGTERM'));
