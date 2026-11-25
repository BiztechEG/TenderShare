import { appendFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

export type Level = 'info' | 'warn' | 'error';

export interface Logger {
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}

/** Writes each line to the console and to a daily file in <dataDir>/logs (times in the process time zone, Cairo). */
export function createLogger(dataDir: string): Logger {
  const dir = path.join(dataDir, 'logs');
  mkdirSync(dir, { recursive: true });

  const write = (level: Level, message: string): void => {
    const now = new Date();
    const stamp = localStamp(now);
    const line = `${stamp} ${level.toUpperCase()} ${message}`;
    (level === 'error' ? console.error : console.log)(line);
    appendFileSync(path.join(dir, `tendershare-${stamp.slice(0, 10)}.log`), line + '\n', 'utf8');
  };

  return {
    info: (m) => write('info', m),
    warn: (m) => write('warn', m),
    error: (m) => write('error', m),
  };
}

function localStamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
