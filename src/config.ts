import path from 'node:path';
import { PLATFORMS, type Platform, STORY_PLATFORMS } from './engine/platforms.ts';
import { FACEBOOK_GRAPH_VERSION } from './engine/publish/facebook.ts';

export const TIMEZONE = 'Africa/Cairo';

export type EntityNameMode = 'real' | 'generic';
/** The post designs (CNT-15, ADR-060): each in turn, post by post, or one fixed */
export const POST_DESIGNS = ['rotate', 'a', 'b', 'c'] as const;
export type PostDesign = (typeof POST_DESIGNS)[number];
/** What makes a tender post's image (CNT-16, ADR-059): the AI all of it, the AI the scene under the template's text, or the template with a library image */
export const IMAGE_MODES = ['full', 'scene', 'template'] as const;
export type ImageMode = (typeof IMAGE_MODES)[number];
/** What writes a tender post's caption (CNT-17, ADR-059, ADR-062): the AI its opening, or the template all of it */
export const CAPTION_MODES = ['ai', 'template'] as const;
export type CaptionMode = (typeof CAPTION_MODES)[number];
/** A platform's public link and account name, for the line asking readers to follow it (CNT-11); null when not set */
/**
 * Each platform's public link and account name (CNT-11), and the page listing them all (`hub`, CNT-20): set, it is the
 * whole line on every platform but Instagram, whose captions' links do not open.
 */
export type FollowAccounts = Record<Platform, { url: string | null; name: string | null }>;
export type Follow = FollowAccounts & { hub?: string };

/** OpenAI's image quality (ADR-026) */
export const IMAGE_QUALITIES = ['low', 'medium', 'high', 'auto'] as const;
export type ImageQuality = (typeof IMAGE_QUALITIES)[number];

export interface Config {
  siteApiUrl: string;
  socialApiSecret: string;
  dataDir: string;
  /** The daily copy of the database (ENV-04, ADR-014, ADR-028): its folder, `<dataDir>/backups` when not set, and how many are kept */
  backup: { dir: string; keep: number };
  boardPort: number;
  /** The kill switch in the settings (APR-04, ADR-027): on stops all publishing, whatever the board says */
  killSwitch: boolean;
  /**
   * Whether each post waits for the admin's approval (`APPROVAL`, APR-03, ADR-073): off, the program approves it by
   * itself and publishes it at its time, and the admin gets each with a delete button (APR-15, ADR-082); a post with a
   * full AI image still waits (ADR-077)
   */
  approval: boolean;
  entityNameMode: EntityNameMode;
  /** The design of the posts' images (CNT-15, ADR-060): `rotate` takes A, B and C in turn; a letter fixes one */
  postDesign: PostDesign;
  imageMode: ImageMode;
  captionMode: CaptionMode;
  /** Single posts a day per platform (CNT-01) */
  postsPerDay: Record<Platform, number>;
  /** Each platform's post times, "HH:MM" Cairo time, earliest first: the day's first post takes the first (CNT-10) */
  postTimes: Record<Platform, string[]>;
  /**
   * The most targets a platform may have on one Cairo day, every kind of post counted (PUB-04, ADR-039): approving past
   * it is refused, and it is checked again when the post's time comes. A platform not named has no limit.
   */
  dailyLimits: Partial<Record<Platform, number>>;
  /** Every n-th post of the day is a paid tender's teaser; 0 makes none (CNT-07, ADR-024) */
  paidEvery: number;
  /** The daily archive post (CNT-08, ADR-008, ADR-025): its platforms, the Cairo time it is first looked for each day (CNT-21, ADR-088), and the fewest tenders it is made for */
  archive: { platforms: Platform[]; from: string; minTenders: number };
  /**
   * The weekly educational post (EXT-04, ADR-057): its platforms (none: no educational posts), its Cairo weekday (0 is
   * Sunday) and time, the link its caption gives, and the subscription's cost a day in pounds that some library posts
   * say ("أقل من X جنيه في اليوم"); null leaves those posts out. The subscription's price is never said.
   */
  education: { platforms: Platform[]; weekday: number; time: string; url: string; dailyCost: number | null };
  /** Tenders in the 09:00 Telegram digest (PUB-01) */
  digestSize: number;
  /** Tender types that are not an open call, never selected (CNT-01) */
  skippedTenderTypes: string[];
  /**
   * The approval bot (APR-02) and the channel it publishes to (PUB-01): `@name` or the channel's ID, null when not set;
   * null when no token is set, so the bot is off and nothing is published on Telegram
   */
  telegram: { token: string; chatIds: string[]; channel: string | null } | null;
  /**
   * The Facebook page the approved posts go to (PUB-02, ADR-034): its ID, a long-lived page token (a secret) and the
   * Graph API version. Null when neither the ID nor the token is set: nothing is published on Facebook.
   */
  facebook: { pageId: string; token: string; version: string } | null;
  /**
   * The Instagram business account the approved posts go to (PUB-03, ADR-035), through the Facebook page's token. Null
   * when not set: nothing is published on Instagram.
   */
  instagram: { accountId: string } | null;
  /**
   * The LinkedIn company page the approved posts go to through the program's browser (PUB-04, ADR-040, ADR-042): its
   * number, from its admin link. Null when not set: nothing is published on LinkedIn.
   */
  linkedin: { pageId: string } | null;
  /**
   * The WhatsApp channel the approved posts go to through the program's browser (PUB-05, ADR-040, ADR-043): its name,
   * exactly as WhatsApp shows it. Null when not set: nothing is published on WhatsApp.
   */
  whatsapp: { channel: string } | null;
  /**
   * The post image from OpenAI's image API (CNT-09, ADR-023, ADR-026): the key, the model, the quality and the images
   * a Cairo day may make. Null when no key is set or the cap is 0: the posts take library images (CNT-04).
   */
  images: { apiKey: string; model: string; quality: ImageQuality; perDay: number } | null;
  /**
   * The tender captions' opening from OpenAI's text API with `CAPTION_MODE=ai` (CNT-17, ADR-062): the key, the model and
   * the asks a Cairo day may make. Null when no key is set or the cap is 0: the captions are the template's.
   */
  captions: { apiKey: string; model: string; perDay: number } | null;
  /**
   * Reading the comments on the program's posts (ENG-01, ADR-078): every this many minutes, 0 for never; and the
   * OpenAI model that sorts them, null when no key is set: they are kept unsorted. The replies to their questions and
   * thanks (ENG-02, ADR-079): whether each waits for the admin's approval (`REPLY_APPROVAL`, ADR-075), and the
   * questions the AI may answer on a Cairo day. The replies and deletes on LinkedIn on a Cairo day
   * (`LINKEDIN_ACTIONS_PER_DAY`, ENG-04, ADR-083), 0 for none; and the reads of LinkedIn's comments on a Cairo day, at
   * random times (`LINKEDIN_COMMENT_READS_PER_DAY`, ENG-09, ADR-092), 0 for none.
   */
  comments: { everyMinutes: number; sort: { apiKey: string; model: string } | null; replies: { approval: boolean; perDay: number }; linkedinPerDay: number; linkedinReadsPerDay: number };
  /**
   * Each platform's public link (`FOLLOW_<PLATFORM>`) and account name (`FOLLOW_NAME_<PLATFORM>`), named in every
   * caption of the other platforms (CNT-11); Instagram's captions take the names, since their links do not open. With
   * `FOLLOW_HUB` (CNT-20), the other platforms' captions take that one link instead.
   */
  follow: Follow;
  /** Settings left in .env that the program no longer reads, each said with why at start (CNT-21) */
  ignored: string[];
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

  const killSwitch = value('KILL_SWITCH') ?? 'off';
  if (killSwitch !== 'on' && killSwitch !== 'off') problems.push(`KILL_SWITCH must be "on" or "off", got "${killSwitch}"`);
  const approval = value('APPROVAL') ?? 'on';
  if (approval !== 'on' && approval !== 'off') problems.push(`APPROVAL must be "on" or "off", got "${approval}"`);

  const entityNameMode = value('ENTITY_NAME_MODE') ?? 'real';
  if (entityNameMode !== 'real' && entityNameMode !== 'generic') {
    problems.push(`ENTITY_NAME_MODE must be "real" or "generic", got "${entityNameMode}"`);
  }

  const postDesign = (value('POST_DESIGN') ?? 'rotate').toLowerCase();
  if (!(POST_DESIGNS as readonly string[]).includes(postDesign)) problems.push(`POST_DESIGN must be rotate, A, B or C, got "${value('POST_DESIGN')}"`);
  const imageMode = (value('IMAGE_MODE') ?? 'scene').toLowerCase();
  if (!(IMAGE_MODES as readonly string[]).includes(imageMode)) problems.push(`IMAGE_MODE must be full, scene or template, got "${value('IMAGE_MODE')}"`);
  const captionMode = (value('CAPTION_MODE') ?? 'template').toLowerCase();
  if (!(CAPTION_MODES as readonly string[]).includes(captionMode)) problems.push(`CAPTION_MODE must be ai or template, got "${value('CAPTION_MODE')}"`);

  const wholeNumber = (name: string, fallback: number, min: number, max: number): number => {
    const text = value(name) ?? String(fallback);
    const n = Number(text);
    if (!Number.isInteger(n) || n < min || n > max) {
      problems.push(`${name} must be a whole number from ${min} to ${max}, got "${text}"`);
    }
    return n;
  };
  const postsPerDay = Object.fromEntries(
    PLATFORMS.map((p) => [p, wholeNumber(`POSTS_PER_DAY_${p.toUpperCase()}`, DEFAULT_POSTS_PER_DAY[p], 0, 10)]),
  ) as Record<Platform, number>;
  const postTimes = Object.fromEntries(
    PLATFORMS.map((p) => {
      const name = `POST_TIMES_${p.toUpperCase()}`;
      const text = value(name) ?? DEFAULT_POST_TIMES[p];
      const times = text.split(',').map((t) => t.trim()).filter((t) => t !== '');
      const bad = times.find((t) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(t));
      if (bad !== undefined) problems.push(`${name} must be times like 10:00 separated by commas, got "${bad}"`);
      else if (times.some((t, i) => i > 0 && t <= times[i - 1]!)) problems.push(`${name} must list its times earliest first, each once, got "${text}"`);
      else if (Number.isInteger(postsPerDay[p]) && times.length < postsPerDay[p]) {
        problems.push(`${name} has ${times.length} times but POSTS_PER_DAY_${p.toUpperCase()} is ${postsPerDay[p]}: give a time for each post`);
      }
      return [p, times];
    }),
  ) as Record<Platform, string[]>;
  const paidEvery = wholeNumber('PAID_EVERY', 3, 0, 10);
  const time = (name: string, fallback: string): string => {
    const text = value(name) ?? fallback;
    if (!TIME.test(text)) problems.push(`${name} must be a time like 08:00, got "${text}"`);
    return text;
  };
  const archivePlatforms = (value('ARCHIVE_PLATFORMS') ?? PLATFORMS.join(','))
    .split(',')
    .map((p) => p.trim().toLowerCase())
    .filter((p) => p !== '');
  for (const p of archivePlatforms) if (!(PLATFORMS as readonly string[]).includes(p)) problems.push(`ARCHIVE_PLATFORMS must name platforms from ${PLATFORMS.join(', ')}, got "${p}"`);
  if (archivePlatforms.length === 0) problems.push('ARCHIVE_PLATFORMS must name at least one platform');
  const archive = {
    platforms: PLATFORMS.filter((p) => archivePlatforms.includes(p)),
    from: time('ARCHIVE_FROM', '08:00'),
    minTenders: wholeNumber('ARCHIVE_MIN_TENDERS', 50, 1, 10000),
  };
  // Settings no longer read: left in .env they are said at start, not refused, so an old .env still starts.
  const ignored = Object.entries(DROPPED).flatMap(([name, why]) => (value(name) === undefined ? [] : [`${name} in .env is no longer read: ${why}`]));
  const educationText = value('EDUCATION_PLATFORMS') ?? 'telegram,facebook,instagram';
  const educationPlatforms = educationText.toLowerCase() === 'none' ? [] : educationText.split(',').map((p) => p.trim().toLowerCase()).filter((p) => p !== '');
  // Only these three: LinkedIn's and WhatsApp's daily limits stay as ADR-039 set them (ADR-057, RV64-04).
  for (const p of educationPlatforms) if (!(EDUCATION_PLATFORMS as readonly string[]).includes(p)) problems.push(`EDUCATION_PLATFORMS must name platforms from ${EDUCATION_PLATFORMS.join(', ')} (ADR-057), or be "none", got "${p}"`);
  if (educationText.toLowerCase() !== 'none' && educationPlatforms.length === 0) problems.push(`EDUCATION_PLATFORMS must name at least one platform, or be "none", got "${educationText}"`);
  const weekdayText = (value('EDUCATION_DAY') ?? 'tuesday').toLowerCase();
  const weekday = WEEKDAYS.indexOf(weekdayText);
  if (weekday === -1) problems.push(`EDUCATION_DAY must be a weekday in English (${WEEKDAYS.join(', ')}), got "${weekdayText}"`);
  const educationUrl = value('EDUCATION_URL') ?? DEFAULT_EDUCATION_URL;
  if (!isHttpUrl(educationUrl)) problems.push(`EDUCATION_URL must be a whole http:// or https:// address, got "${educationUrl}"`);
  const dailyCost = value('EDUCATION_DAILY_COST') === undefined ? null : wholeNumber('EDUCATION_DAILY_COST', 0, 1, 1000);
  const education = {
    platforms: PLATFORMS.filter((p) => educationPlatforms.includes(p)),
    weekday,
    time: time('EDUCATION_TIME', '12:00'),
    url: educationUrl,
    dailyCost,
  };
  // Made from 07:00 on its weekday: an earlier time leaves the admin no room to see and approve it (its approval closes
  // 1 minute before its time, APR-13).
  if (TIME.test(education.time) && education.time < '08:00') problems.push(`EDUCATION_TIME must be 08:00 or later, so the post is made and approved before it, got "${education.time}"`);
  // Each platform's limit, every post counted (ADR-039): the day's posts, Telegram's digest and the archive must fit
  // under it, or the approval of the last one would be refused every day. On Instagram and Facebook each of them has
  // its story, counted too (ADR-052); the digest has no image, so no story. On its weekday the educational post is one
  // more (ADR-057).
  const dailyLimits: Partial<Record<Platform, number>> = {};
  for (const p of PLATFORMS) {
    const name = `DAILY_LIMIT_${p.toUpperCase()}`;
    const fallback = DEFAULT_DAILY_LIMITS[p];
    if (value(name) === undefined && fallback === undefined) continue;
    const limit = wholeNumber(name, fallback ?? 0, 1, 50);
    dailyLimits[p] = limit;
    const extra = [p === 'telegram' && 'the digest', archive.platforms.includes(p) && 'the archive post', education.platforms.includes(p) && 'the weekly educational post'].filter((e) => e !== false);
    const stories = STORY_PLATFORMS.includes(p);
    const day = (postsPerDay[p] + extra.length) * (stories ? 2 : 1);
    if (Number.isInteger(limit) && Number.isInteger(postsPerDay[p]) && day > limit) {
      const what = [`POSTS_PER_DAY_${p.toUpperCase()}`, ...extra].join(', ');
      problems.push(`${name} is ${limit}, but ${p} gets ${day} posts a day (${stories ? `${what}, each with its story` : what}): raise it, or post less there`);
    }
  }
  const digestSize = wholeNumber('TELEGRAM_DIGEST_SIZE', 5, 3, 5);
  const skippedTenderTypes = (value('SKIPPED_TENDER_TYPES') ?? 'استدراك,نتيجة')
    .split(',')
    .map((t) => t.trim())
    .filter((t) => t !== '');

  // The token is a secret: a problem with it never repeats its value.
  const telegramToken = value('TELEGRAM_BOT_TOKEN');
  const chatIds = (value('TELEGRAM_CHAT_IDS') ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter((id) => id !== '');
  if (telegramToken !== undefined && !/^\d+:[\w-]{30,}$/.test(telegramToken)) {
    problems.push('TELEGRAM_BOT_TOKEN does not look like a bot token from BotFather (digits, a colon, then letters and digits)');
  }
  for (const id of chatIds) if (!/^-?\d+$/.test(id)) problems.push(`TELEGRAM_CHAT_IDS must be chat IDs (whole numbers) separated by commas, got "${id}"`);
  // A token with no chat yet is allowed: the bot answers no one and logs who wrote to it, which is how the admin
  // finds their chat ID.
  if (telegramToken === undefined && chatIds.length > 0) problems.push('TELEGRAM_BOT_TOKEN is required when TELEGRAM_CHAT_IDS is set');
  const channel = value('TELEGRAM_CHANNEL') ?? null;
  // The value is not shown: it may be the bot's token pasted in the wrong place (RV29-03).
  if (channel !== null && !/^(@[A-Za-z][A-Za-z0-9_]{3,}|-100\d+)$/.test(channel)) {
    problems.push(`TELEGRAM_CHANNEL must be the channel's @name or its ID (-100 then digits); the value set (${channel.length} characters) is neither`);
  }
  if (telegramToken === undefined && channel !== null) problems.push('TELEGRAM_BOT_TOKEN is required when TELEGRAM_CHANNEL is set');
  // A post that goes out by itself reaches the admin with its delete button through the bot only (APR-15, ADR-082).
  if (approval === 'off' && (telegramToken === undefined || chatIds.length === 0)) {
    problems.push('APPROVAL=off needs TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_IDS: each post that goes out by itself is sent to the admin with a delete button');
  }

  // The token is a secret: a problem with it, or with the ID or the version (a token pasted there by mistake), never
  // repeats its value (RV31-02).
  const pageId = value('FACEBOOK_PAGE_ID');
  const pageToken = value('FACEBOOK_PAGE_TOKEN');
  const graphVersion = value('FACEBOOK_GRAPH_VERSION') ?? FACEBOOK_GRAPH_VERSION;
  if (pageId !== undefined && !/^\d{5,}$/.test(pageId)) problems.push(`FACEBOOK_PAGE_ID must be the page's ID (digits only); the value set (${pageId.length} characters) is not`);
  if (pageToken !== undefined && !/^[A-Za-z0-9]{20,}$/.test(pageToken)) problems.push('FACEBOOK_PAGE_TOKEN does not look like a page token (letters and digits only, no spaces)');
  if (pageId !== undefined && pageToken === undefined) problems.push('FACEBOOK_PAGE_TOKEN is required when FACEBOOK_PAGE_ID is set');
  if (pageId === undefined && pageToken !== undefined) problems.push('FACEBOOK_PAGE_ID is required when FACEBOOK_PAGE_TOKEN is set');
  if (!/^v\d{2,}\.\d$/.test(graphVersion)) problems.push(`FACEBOOK_GRAPH_VERSION must be a Graph API version like v26.0; the value set (${graphVersion.length} characters) is not`);

  // Not repeated in an error either: it may be a token pasted in the wrong place.
  const accountId = value('INSTAGRAM_ACCOUNT_ID');
  if (accountId !== undefined && !/^\d{5,}$/.test(accountId)) problems.push(`INSTAGRAM_ACCOUNT_ID must be the account's ID (digits only); the value set (${accountId.length} characters) is not`);
  if (accountId !== undefined && (pageId === undefined || pageToken === undefined)) problems.push('INSTAGRAM_ACCOUNT_ID needs FACEBOOK_PAGE_ID and FACEBOOK_PAGE_TOKEN: Instagram is published with the page token');

  const linkedInPage = value('LINKEDIN_PAGE_ID');
  if (linkedInPage !== undefined && !/^\d{3,}$/.test(linkedInPage)) problems.push(`LINKEDIN_PAGE_ID must be the company page's number from its admin link (linkedin.com/company/<number>/admin); the value set (${linkedInPage.length} characters) is not`);

  const whatsAppChannel = value('WHATSAPP_CHANNEL');
  if (whatsAppChannel !== undefined && (whatsAppChannel.length > 100 || /[\r\n]/.test(whatsAppChannel))) problems.push("WHATSAPP_CHANNEL must be the channel's name as WhatsApp shows it, on one line and at most 100 characters");

  // The key is a secret: a problem with it never repeats its value.
  const openAiKey = value('OPENAI_API_KEY');
  if (openAiKey !== undefined && /\s/.test(openAiKey)) problems.push('OPENAI_API_KEY must be one word, with no spaces');
  const imageModel = value('OPENAI_IMAGE_MODEL') ?? 'gpt-image-2';
  if (!/^[\w.-]+$/.test(imageModel)) problems.push(`OPENAI_IMAGE_MODEL must be a model name like gpt-image-2, got "${imageModel}"`);
  const imageQuality = value('OPENAI_IMAGE_QUALITY') ?? 'medium';
  if (!(IMAGE_QUALITIES as readonly string[]).includes(imageQuality)) problems.push(`OPENAI_IMAGE_QUALITY must be one of ${IMAGE_QUALITIES.join(', ')}, got "${imageQuality}"`);
  const imagesPerDay = wholeNumber('OPENAI_IMAGES_PER_DAY', 10, 0, 100);
  const captionModel = value('OPENAI_CAPTION_MODEL') ?? 'gpt-6.1-terra';
  if (!/^[\w.-]+$/.test(captionModel)) problems.push(`OPENAI_CAPTION_MODEL must be a model name like gpt-6.1-terra, got "${captionModel}"`);
  const captionsPerDay = wholeNumber('OPENAI_CAPTIONS_PER_DAY', 30, 0, 200);
  const commentsEvery = wholeNumber('COMMENTS_EVERY_MINUTES', 5, 0, 30);
  const commentModel = value('OPENAI_COMMENT_MODEL') ?? captionModel;
  if (!/^[\w.-]+$/.test(commentModel)) problems.push(`OPENAI_COMMENT_MODEL must be a model name like gpt-6.1-terra, got "${commentModel}"`);
  const replyApproval = value('REPLY_APPROVAL') ?? 'on';
  if (replyApproval !== 'on' && replyApproval !== 'off') problems.push(`REPLY_APPROVAL must be "on" or "off", got "${replyApproval}"`);
  const repliesPerDay = wholeNumber('OPENAI_REPLIES_PER_DAY', 30, 0, 200);
  const linkedinPerDay = wholeNumber('LINKEDIN_ACTIONS_PER_DAY', 5, 0, 50);
  const linkedinReadsPerDay = wholeNumber('LINKEDIN_COMMENT_READS_PER_DAY', 1, 0, 2);

  // Runtime data (database, browser profiles, logs) must never reach Git: inside the project only data/ is ignored.
  const dataDir = path.resolve(rootDir, value('DATA_DIR') ?? 'data');
  if (isInside(rootDir, dataDir) && !isInside(path.join(rootDir, 'data'), dataDir)) {
    problems.push(`DATA_DIR must be the project's data folder (or inside it) or a folder outside the project, got "${value('DATA_DIR')}"`);
  }
  // The copies hold the database, so they follow the same rule as DATA_DIR.
  const backupText = value('BACKUP_DIR');
  const backupDir = backupText === undefined ? path.join(dataDir, 'backups') : path.resolve(rootDir, backupText);
  if (isInside(rootDir, backupDir) && !isInside(path.join(rootDir, 'data'), backupDir)) {
    problems.push(`BACKUP_DIR must be inside the project's data folder or a folder outside the project, got "${backupText}"`);
  }
  const backupKeep = wholeNumber('BACKUP_KEEP', 14, 1, 365);

  const follow: Follow = Object.fromEntries(
    PLATFORMS.map((p) => {
      const name = `FOLLOW_${p.toUpperCase()}`;
      const url = value(name) ?? null;
      if (url !== null && !isHttpUrl(url)) problems.push(`${name} must be a whole http:// or https:// address, got "${url}"`);
      return [p, { url, name: value(`FOLLOW_NAME_${p.toUpperCase()}`) ?? null }];
    }),
  ) as FollowAccounts;
  const hub = value('FOLLOW_HUB');
  if (hub !== undefined && !isHttpUrl(hub)) problems.push(`FOLLOW_HUB must be a whole http:// or https:// address, got "${hub}"`);
  else if (hub !== undefined) follow.hub = hub;

  if (problems.length > 0) throw new ConfigError(problems);

  return {
    siteApiUrl: siteApiUrl!.replace(/\/+$/, ''),
    socialApiSecret: socialApiSecret!,
    dataDir,
    backup: { dir: backupDir, keep: backupKeep },
    boardPort,
    killSwitch: killSwitch === 'on',
    approval: approval === 'on',
    entityNameMode: entityNameMode as EntityNameMode,
    postDesign: postDesign as PostDesign,
    imageMode: imageMode as ImageMode,
    captionMode: captionMode as CaptionMode,
    postsPerDay,
    postTimes,
    dailyLimits,
    paidEvery,
    archive,
    education,
    ignored,
    digestSize,
    skippedTenderTypes,
    telegram: telegramToken === undefined ? null : { token: telegramToken, chatIds: [...new Set(chatIds)], channel },
    facebook: pageId === undefined || pageToken === undefined ? null : { pageId, token: pageToken, version: graphVersion },
    instagram: accountId === undefined ? null : { accountId },
    linkedin: linkedInPage === undefined ? null : { pageId: linkedInPage },
    whatsapp: whatsAppChannel === undefined ? null : { channel: whatsAppChannel },
    images: openAiKey === undefined || imagesPerDay === 0 ? null : { apiKey: openAiKey, model: imageModel, quality: imageQuality as ImageQuality, perDay: imagesPerDay },
    captions: openAiKey === undefined || captionsPerDay === 0 ? null : { apiKey: openAiKey, model: captionModel, perDay: captionsPerDay },
    comments: {
      everyMinutes: commentsEvery,
      sort: openAiKey === undefined ? null : { apiKey: openAiKey, model: commentModel },
      replies: { approval: replyApproval === 'on', perDay: repliesPerDay },
      linkedinPerDay,
      linkedinReadsPerDay,
    },
    follow,
  };
}

/** Settings the program no longer reads, each with why */
const DROPPED: Record<string, string> = {
  ARCHIVE_UNTIL: "the archive is asked for every hour until it comes, that day and the next (CNT-21, ADR-088); remove the line",
};

/**
 * Said at every start while the copies are inside DATA_DIR, as they are when BACKUP_DIR is not set: a disk that fails
 * takes them with the database (ADR-028). Null when they are elsewhere.
 */
export function backupWarning(config: Pick<Config, 'dataDir' | 'backup'>): string | null {
  if (!isInside(config.dataDir, config.backup.dir)) return null;
  return `The database copies go to ${config.backup.dir}, on this PC with the database: set BACKUP_DIR in .env to a OneDrive folder or another drive`;
}

/**
 * The start log's lines on how often each platform's comments are read: LinkedIn's are read a few times a day at random
 * times, or not at all (ENG-09, ADR-092), so it has its own line and is never named among the platforms read every few
 * minutes (FIX-25).
 */
export function commentsStartLines(config: Pick<Config, 'telegram' | 'facebook' | 'instagram' | 'linkedin' | 'comments'>): string[] {
  const lines: string[] = [];
  const often = [config.telegram?.channel && 'Telegram', config.facebook && 'Facebook', config.facebook && config.instagram && 'Instagram'].filter(Boolean);
  if (often.length > 0) lines.push(`Comments read every ${config.comments.everyMinutes} minutes on ${often.join(', ')}`);
  if (config.linkedin) {
    const reads = config.comments.linkedinReadsPerDay;
    const cap = config.comments.linkedinPerDay;
    const read = reads === 0 ? "LinkedIn's comments are not read (LINKEDIN_COMMENT_READS_PER_DAY is 0)" : `LinkedIn's comments read in the program's browser ${reads === 1 ? 'once' : `${reads} times`} a day, at random times from 10:00 to 22:00 (LINKEDIN_COMMENT_READS_PER_DAY)`;
    lines.push(`${read}; ${cap === 0 ? 'no replies or deletes there (LINKEDIN_ACTIONS_PER_DAY is 0)' : `at most ${cap} replies and deletes there a day (LINKEDIN_ACTIONS_PER_DAY)`}`);
  }
  return lines;
}

/** The two systems `npm run contract:check` compares (SRC-03); not used by the program itself. */
export interface CheckConfig {
  /** `site`: where that system's pages are opened, in place of the links' own host (RV15-03); null opens the links as sent */
  legacy: { url: string; secret: string; site: string | null };
  new: { url: string; secret: string; site: string | null };
}

/** Reads the contract check's settings; each secret falls back to SOCIAL_API_SECRET. Reports every problem at once. */
export function loadCheckConfig(env: Env): CheckConfig {
  const problems: string[] = [];
  const value = (name: string): string | undefined => {
    const raw = env[name]?.trim();
    return raw === '' ? undefined : raw;
  };
  const system = (name: 'LEGACY' | 'NEW') => {
    const url = value(`CHECK_${name}_URL`);
    if (url === undefined) problems.push(`CHECK_${name}_URL is required`);
    else if (!isHttpUrl(url)) problems.push(`CHECK_${name}_URL must be a whole http:// or https:// address, got "${url}"`);
    const secret = value(`CHECK_${name}_SECRET`) ?? value('SOCIAL_API_SECRET');
    if (secret === undefined) problems.push(`CHECK_${name}_SECRET (or SOCIAL_API_SECRET) is required`);
    const site = value(`CHECK_${name}_SITE_URL`);
    if (site !== undefined && !isHttpUrl(site)) problems.push(`CHECK_${name}_SITE_URL must be a whole http:// or https:// address, got "${site}"`);
    return { url: (url ?? '').replace(/\/+$/, ''), secret: secret ?? '', site: site?.replace(/\/+$/, '') ?? null };
  };
  const legacy = system('LEGACY');
  const next = system('NEW');
  if (problems.length === 0 && legacy.url === next.url) problems.push('CHECK_LEGACY_URL and CHECK_NEW_URL are the same address');
  if (problems.length > 0) throw new ConfigError(problems);
  return { legacy, new: next };
}

/** A Cairo clock time, HH:MM */
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
/** EDUCATION_DAY's names, in JavaScript's order (0 is Sunday) */
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
/** The platforms the weekly educational post may go to (ADR-057) */
const EDUCATION_PLATFORMS: readonly Platform[] = ['telegram', 'facebook', 'instagram'];
/** Where an educational post sends its readers when EDUCATION_URL is not set: the site's home (ADR-057) */
const DEFAULT_EDUCATION_URL = 'https://tenderegypt.com';

/** CNT-01: 3 for Facebook, Instagram and Telegram (10:00, 14:30, 20:00, PUB-01); 1 for LinkedIn and WhatsApp (PUB-04). */
const DEFAULT_POSTS_PER_DAY: Record<Platform, number> = { telegram: 3, facebook: 3, instagram: 3, linkedin: 1, whatsapp: 1 };
/**
 * ADR-039: LinkedIn and WhatsApp 2 (the day's post and the archive), Instagram 10 (its 3 posts, the archive and the
 * weekly educational post with their stories, ADR-052, ADR-057; far under Meta's own limit, which PUB-03 asks before
 * each post); Telegram and Facebook none.
 */
const DEFAULT_DAILY_LIMITS: Partial<Record<Platform, number>> = { instagram: 10, linkedin: 2, whatsapp: 2 };
/** PUB-01: 10:00, 14:30 and 20:00; LinkedIn's and WhatsApp's one post is the day's first, at 10:00 (CNT-10, the supervisor on 2026-11-27). */
const DEFAULT_POST_TIMES: Record<Platform, string> = { telegram: '10:00,14:30,20:00', facebook: '10:00,14:30,20:00', instagram: '10:00,14:30,20:00', linkedin: '10:00', whatsapp: '10:00' };

/**
 * A whole http or https address, written out: "https:host", "https:///host" and backslashes are refused though URL
 * would mend them (RV56-02, RV80-01).
 */
function isHttpUrl(text: string): boolean {
  if (!/^https?:\/\/[^\s/\\?#][^\s\\]*$/i.test(text)) return false;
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
  // A name that only starts with dots ("..backups") is a folder inside, not the parent (RV25-01).
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}
