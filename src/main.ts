import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ConfigError, TIMEZONE, loadConfig } from './config.ts';
import { createLogger } from './log.ts';
import { BOARD_HOST, buildBoardServer } from './engine/board/server.ts';

// Every time in the program is Cairo time; set before any Date is made.
process.env.TZ = TIMEZONE;

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envFile = path.join(rootDir, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

const { version } = JSON.parse(readFileSync(path.join(rootDir, 'package.json'), 'utf8')) as { version: string };

let config;
try {
  config = loadConfig(process.env, rootDir);
} catch (err) {
  if (err instanceof ConfigError) {
    // Run hidden by Task Scheduler there is no console to read, so keep the reason in the default log folder.
    createLogger(path.join(rootDir, 'data')).error(err.message);
    process.exit(1);
  }
  throw err;
}

const log = createLogger(config.dataDir);
const board = buildBoardServer(version);

try {
  await board.listen({ host: BOARD_HOST, port: config.boardPort });
} catch (err) {
  log.error(`The board could not start on port ${config.boardPort}: ${(err as Error).message}`);
  process.exit(1);
}

log.info(`TenderShare ${version} started; board on http://${BOARD_HOST}:${config.boardPort}; site API ${config.siteApiUrl}`);

const stop = async (signal: string) => {
  log.info(`Stopping (${signal})`);
  await board.close();
  process.exit(0);
};
process.once('SIGINT', () => void stop('SIGINT'));
process.once('SIGTERM', () => void stop('SIGTERM'));
