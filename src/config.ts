import path from 'node:path';

export const TIMEZONE = 'Africa/Cairo';

export type EntityNameMode = 'real' | 'generic';

export interface Config {
  siteApiUrl: string;
  socialApiSecret: string;
  dataDir: string;
  boardPort: number;
  entityNameMode: EntityNameMode;
}

export class ConfigError extends Error {
  readonly problems: string[];

  constructor(problems: string[]) {
    super(`Invalid settings in .env:\n- ${problems.join('\n- ')}`);
    this.name = 'ConfigError';
    this.problems = problems;
  }
}

type Env = Record<string, string | undefined>;

/** Reads the settings from environment variables; reports every problem at once. */
export function loadConfig(env: Env, rootDir: string): Config {
  const problems: string[] = [];
  const value = (name: string): string | undefined => {
    const raw = env[name]?.trim();
    return raw === '' ? undefined : raw;
  };

  const siteApiUrl = value('SITE_API_URL');
  if (siteApiUrl === undefined) {
    problems.push('SITE_API_URL is required');
  } else if (!isHttpUrl(siteApiUrl)) {
    problems.push(`SITE_API_URL must be a whole http:// or https:// address, got "${siteApiUrl}"`);
  }

  const socialApiSecret = value('SOCIAL_API_SECRET');
  if (socialApiSecret === undefined) problems.push('SOCIAL_API_SECRET is required');

  const portText = value('BOARD_PORT') ?? '4300';
  const boardPort = Number(portText);
  if (!Number.isInteger(boardPort) || boardPort < 1024 || boardPort > 65535) {
    problems.push(`BOARD_PORT must be a whole number from 1024 to 65535, got "${portText}"`);
  }

  const entityNameMode = value('ENTITY_NAME_MODE') ?? 'real';
  if (entityNameMode !== 'real' && entityNameMode !== 'generic') {
    problems.push(`ENTITY_NAME_MODE must be "real" or "generic", got "${entityNameMode}"`);
  }

  // Runtime data (database, browser profiles, logs) must never reach Git: inside the project only data/ is ignored.
  const dataDir = path.resolve(rootDir, value('DATA_DIR') ?? 'data');
  if (isInside(rootDir, dataDir) && !isInside(path.join(rootDir, 'data'), dataDir)) {
    problems.push(`DATA_DIR must be the project's data folder (or inside it) or a folder outside the project, got "${value('DATA_DIR')}"`);
  }

  if (problems.length > 0) throw new ConfigError(problems);

  return {
    siteApiUrl: siteApiUrl!.replace(/\/+$/, ''),
    socialApiSecret: socialApiSecret!,
    dataDir,
    boardPort,
    entityNameMode: entityNameMode as EntityNameMode,
  };
}

function isHttpUrl(text: string): boolean {
  try {
    const url = new URL(text);
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname !== '';
  } catch {
    return false;
  }
}

/** True when `target` is `dir` itself or below it. */
function isInside(dir: string, target: string): boolean {
  const rel = path.relative(path.resolve(dir), target);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}
