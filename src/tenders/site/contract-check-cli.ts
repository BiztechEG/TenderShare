// `npm run contract:check [-- --since YYYY-MM-DD] [--date YYYY-MM-DD ...]` (SRC-03).
// Defaults: tenders since two days back, the archive of yesterday (Cairo). Exit 0 when the systems answer the same,
// 1 when they differ, 2 when the settings or the arguments are wrong.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { ConfigError, loadCheckConfig } from '../../config.ts';
import { addDays, inCairo, isDay } from '../dates.ts';
import { clicksRange, formatReport, runContractCheck } from './contract-check.ts';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const envFile = path.join(rootDir, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

const stop = (message: string): never => {
  console.error(message);
  process.exit(2);
};

let config;
try {
  config = loadCheckConfig(process.env);
} catch (err) {
  if (err instanceof ConfigError) stop(err.message);
  throw err;
}

const today = inCairo(new Date()).day;
let args;
try {
  args = parseArgs({ options: { since: { type: 'string' }, date: { type: 'string', multiple: true } } }).values;
} catch (err) {
  stop((err as Error).message);
}
const since = args!.since ?? addDays(today, -2);
const dates = args!.date ?? [addDays(today, -1)];
for (const day of [since, ...dates]) {
  if (!isDay(day)) stop(`"${day}" is not a YYYY-MM-DD date`);
}

const report = await runContractCheck({ config: config!, since, dates, today, fetchFn: fetch, timeoutMs: 30_000 });
console.log(formatReport(report, { since, dates, clicks: clicksRange(since, today), config: config! }));
process.exit(report.ok ? 0 : 1);
