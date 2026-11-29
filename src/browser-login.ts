import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ConfigError, loadConfig, TIMEZONE } from './config.ts';
import { openProfile, ProfileInUse, profileDir } from './engine/publish/browser.ts';

/**
 * `npm run browser:login -- linkedin` (or `whatsapp`): opens the program's browser profile in a visible window on the
 * site's login page, for the admin to log in by hand once (PUB-04, PUB-05, ADR-040). The session is kept in
 * `<DATA_DIR>/browser-profile/`; the password never passes through the program. Closing the window ends it. Run it
 * while the program is stopped: the profile opens in one place at a time.
 */
process.env.TZ = TIMEZONE;

const SITES: Record<string, { url: string; say: string }> = {
  linkedin: { url: 'https://www.linkedin.com/login', say: 'Log in to LinkedIn with the account that is an admin of the company page, then close the window.' },
  whatsapp: { url: 'https://web.whatsapp.com/', say: 'Scan the QR code with the phone (WhatsApp, Linked devices), wait for the chats to show, then close the window.' },
};

const site = SITES[process.argv[2] ?? ''];
if (!site) {
  console.error(`Usage: npm run browser:login -- ${Object.keys(SITES).join(' | ')}`);
  process.exit(2);
}

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envFile = path.join(rootDir, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);
let dataDir: string;
try {
  dataDir = loadConfig(process.env, rootDir).dataDir;
} catch (err) {
  console.error(err instanceof ConfigError ? err.message : String(err));
  process.exit(1);
}

let context;
try {
  context = await openProfile(profileDir(dataDir), { visible: true });
} catch (err) {
  console.error(err instanceof ProfileInUse ? 'The browser profile is open elsewhere: stop the program (scripts\\task-remove.ps1) and try again.' : String(err));
  process.exit(1);
}
const page = context.pages()[0] ?? (await context.newPage());
await page.goto(site.url);
console.log(`${site.say}\nThe session is kept in ${profileDir(dataDir)}.`);
await new Promise<void>((resolve) => context.on('close', () => resolve()));
console.log('Closed. Start the program again when you are done.');
