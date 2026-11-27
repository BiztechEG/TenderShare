import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ConfigError, TIMEZONE, loadConfig } from './config.ts';
import { createLogger, type Logger } from './log.ts';
import { BOARD_HOST } from './engine/board/server.ts';
import { ENGINE_SCHEMA } from './engine/db/steps.ts';
import { type Program, StartError, startProgram } from './program.ts';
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
try {
  program = await startProgram({
    dataDir: config.dataDir,
    boardPort: config.boardPort,
    version,
    log,
    schema: [ENGINE_SCHEMA, TENDERS_SCHEMA],
    kinds: TENDER_KINDS,
  });
} catch (err) {
  if (!(err instanceof StartError)) throw err;
  log.error(err.message);
  process.exit(1);
}

log.info(`TenderShare ${version} started; board on http://${BOARD_HOST}:${config.boardPort}; site API ${config.siteApiUrl}`);

// The tender idea's jobs (SRC-04). Until the Telegram bot exists (APR-02), an alert is an error line in the log.
const alert = (message: string) => log.error(`Alert for the admin: ${message}`);
const dailyFetch = createDailyFetch({ db: program.db, siteApiUrl: config.siteApiUrl, secret: config.socialApiSecret, log, alert });
program.scheduler.add(dailyFetch.job);
if (dailyFetch.dueAtStart()) {
  log.info('No fetch has succeeded today and 07:00 has passed: fetching now');
  void program.scheduler.runNow(FETCH_JOB);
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
