import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { backupWarning, commentsStartLines, ConfigError, loadCheckConfig, loadConfig } from '../src/config.ts';

const root = path.resolve('/tendershare');
const valid = { SITE_API_URL: 'https://example.test/', SOCIAL_API_SECRET: 'test-secret' };

describe('ENV-01 settings', () => {
  it('reads the required settings and fills the defaults', () => {
    const config = loadConfig(valid, root);
    expect(config).toEqual({
      siteApiUrl: 'https://example.test',
      socialApiSecret: 'test-secret',
      dataDir: path.join(root, 'data'),
      backup: { dir: path.join(root, 'data', 'backups'), keep: 14 },
      boardPort: 4300,
      killSwitch: false,
      approval: true,
      entityNameMode: 'real',
      postDesign: 'rotate',
      imageMode: 'scene',
      captionMode: 'template',
      postsPerDay: { telegram: 3, facebook: 3, instagram: 3, linkedin: 1, whatsapp: 1 },
      postTimes: {
        telegram: ['10:00', '14:30', '20:00'],
        facebook: ['10:00', '14:30', '20:00'],
        instagram: ['10:00', '14:30', '20:00'],
        linkedin: ['10:00'],
        whatsapp: ['10:00'],
      },
      dailyLimits: { instagram: 10, linkedin: 2, whatsapp: 2 },
      paidEvery: 3,
      archive: { platforms: ['telegram', 'facebook', 'instagram', 'linkedin', 'whatsapp'], from: '08:00', minTenders: 50 },
      education: { platforms: ['telegram', 'facebook', 'instagram'], weekday: 2, time: '12:00', url: 'https://tenderegypt.com', dailyCost: null },
      digestSize: 5,
      skippedTenderTypes: ['استدراك', 'نتيجة'],
      telegram: null,
      facebook: null,
      instagram: null,
      linkedin: null,
      whatsapp: null,
      images: null,
      captions: null,
      comments: { everyMinutes: 5, sort: null, replies: { approval: true, perDay: 30 }, linkedinPerDay: 5, linkedinReadsPerDay: 1 },
      follow: {
        telegram: { url: null, name: null },
        facebook: { url: null, name: null },
        instagram: { url: null, name: null },
        linkedin: { url: null, name: null },
        whatsapp: { url: null, name: null },
      },
      ignored: [],
    });
  });

  it('reports every missing or wrong setting at once', () => {
    try {
      loadConfig({ SITE_API_URL: 'example.test', BOARD_PORT: '80' }, root);
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(ConfigError);
      expect((err as ConfigError).problems).toHaveLength(3);
    }
  });

  it('treats an empty value as missing', () => {
    expect(() => loadConfig({ ...valid, SOCIAL_API_SECRET: '  ' }, root)).toThrow(/SOCIAL_API_SECRET is required/);
  });

  it('resolves DATA_DIR from the project folder, inside data/ or outside the project', () => {
    expect(loadConfig({ ...valid, DATA_DIR: 'data/live' }, root).dataDir).toBe(path.join(root, 'data', 'live'));
    const outside = path.resolve('/tendershare-data');
    expect(loadConfig({ ...valid, DATA_DIR: outside }, root).dataDir).toBe(outside);
  });

  it('refuses a DATA_DIR inside the project but outside data/, which Git does not ignore', () => {
    for (const dir of ['other', '.', 'src/data', 'data-copy']) {
      expect(() => loadConfig({ ...valid, DATA_DIR: dir }, root), dir).toThrow(/DATA_DIR must be/);
    }
  });

  it('refuses a SITE_API_URL that is not a whole http address', () => {
    for (const url of ['http://host:abc', 'http://[broken', 'ftp://example.test', 'https://']) {
      expect(() => loadConfig({ ...valid, SITE_API_URL: url }, root), url).toThrow(/SITE_API_URL must be/);
    }
    expect(loadConfig({ ...valid, SITE_API_URL: 'http://localhost:8080/Laravel6/public/' }, root).siteApiUrl).toBe(
      'http://localhost:8080/Laravel6/public',
    );
  });
});

describe('APR-02 the approval bot settings', () => {
  // Made up for the test: the shape of a BotFather token, not a real one.
  const TOKEN = `123456789:${'A'.repeat(35)}`;

  it('reads the token and the chat IDs, comma separated, negative ones too, each once', () => {
    const config = loadConfig({ ...valid, TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_CHAT_IDS: ' 111222333, -1001234567890,111222333 ' }, root);
    expect(config.telegram).toEqual({ token: TOKEN, chatIds: ['111222333', '-1001234567890'], channel: null });
  });

  it("PUB-01 reads the channel as its @name or its ID, and refuses another shape or a channel without a token", () => {
    expect(loadConfig({ ...valid, TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_CHANNEL: ' @tenders_eg ' }, root).telegram?.channel).toBe('@tenders_eg');
    expect(loadConfig({ ...valid, TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_CHANNEL: '-1001234567890' }, root).telegram?.channel).toBe('-1001234567890');
    expect(() => loadConfig({ ...valid, TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_CHANNEL: 'tenders_eg' }, root)).toThrow(/TELEGRAM_CHANNEL must be the channel's @name or its ID .*\(10 characters\) is neither/);
    // RV29-03: the bot's token pasted there by mistake is not written in the error.
    const pasted = (() => {
      try {
        loadConfig({ ...valid, TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_CHANNEL: TOKEN }, root);
      } catch (err) {
        return (err as Error).message;
      }
      return '';
    })();
    expect(pasted).toContain('TELEGRAM_CHANNEL must be');
    expect(pasted).not.toContain(TOKEN);
    expect(() => loadConfig({ ...valid, TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_CHANNEL: '123' }, root)).toThrow(/TELEGRAM_CHANNEL must be/);
    expect(() => loadConfig({ ...valid, TELEGRAM_CHANNEL: '@tenders_eg' }, root)).toThrow(/TELEGRAM_BOT_TOKEN is required when TELEGRAM_CHANNEL is set/);
  });

  it('is off with neither, on with a token alone, and refuses chat IDs without a token', () => {
    expect(loadConfig({ ...valid, TELEGRAM_BOT_TOKEN: ' ', TELEGRAM_CHAT_IDS: '' }, root).telegram).toBeNull();
    // A token alone starts the bot answering no chat, so the admin can find their chat ID in the log.
    expect(loadConfig({ ...valid, TELEGRAM_BOT_TOKEN: TOKEN }, root).telegram).toEqual({ token: TOKEN, chatIds: [], channel: null });
    expect(() => loadConfig({ ...valid, TELEGRAM_CHAT_IDS: '111' }, root)).toThrow(/TELEGRAM_BOT_TOKEN is required when TELEGRAM_CHAT_IDS is set/);
  });

  it('refuses a chat ID that is not a whole number, and a token of the wrong shape without repeating it', () => {
    expect(() => loadConfig({ ...valid, TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_CHAT_IDS: '111,@admin' }, root)).toThrow(/TELEGRAM_CHAT_IDS must be chat IDs .* got "@admin"/);
    const wrong = 'not-a-token-value';
    try {
      loadConfig({ ...valid, TELEGRAM_BOT_TOKEN: wrong, TELEGRAM_CHAT_IDS: '111' }, root);
      expect.unreachable();
    } catch (err) {
      expect((err as ConfigError).problems).toEqual(['TELEGRAM_BOT_TOKEN does not look like a bot token from BotFather (digits, a colon, then letters and digits)']);
      expect((err as Error).message).not.toContain(wrong);
    }
  });
});

describe('PUB-02 the Facebook page settings (ADR-034)', () => {
  // Made up for the test: the shape of a page token, not a real one.
  const TOKEN = 'EAAG' + 'y'.repeat(60);
  const errorOf = (env: Record<string, string>) => {
    try {
      loadConfig({ ...valid, ...env }, root);
    } catch (err) {
      return (err as Error).message;
    }
    return '';
  };

  it('is off with neither the ID nor the token, and on with both, Graph API v26.0 by default', () => {
    expect(loadConfig(valid, root).facebook).toBeNull();
    expect(loadConfig({ ...valid, FACEBOOK_PAGE_ID: ' ', FACEBOOK_PAGE_TOKEN: '' }, root).facebook).toBeNull();
    expect(loadConfig({ ...valid, FACEBOOK_PAGE_ID: ' 102938475610293 ', FACEBOOK_PAGE_TOKEN: TOKEN }, root).facebook).toEqual({ pageId: '102938475610293', token: TOKEN, version: 'v26.0' });
    expect(loadConfig({ ...valid, FACEBOOK_PAGE_ID: '102938475610293', FACEBOOK_PAGE_TOKEN: TOKEN, FACEBOOK_GRAPH_VERSION: 'v27.0' }, root).facebook?.version).toBe('v27.0');
  });

  it('refuses the ID without the token and the token without the ID', () => {
    expect(errorOf({ FACEBOOK_PAGE_ID: '102938475610293' })).toContain('FACEBOOK_PAGE_TOKEN is required when FACEBOOK_PAGE_ID is set');
    const alone = errorOf({ FACEBOOK_PAGE_TOKEN: TOKEN });
    expect(alone).toContain('FACEBOOK_PAGE_ID is required when FACEBOOK_PAGE_TOKEN is set');
    expect(alone).not.toContain(TOKEN);
  });

  it('refuses an ID that is not digits and a token of the wrong shape, never repeating either', () => {
    // The token pasted in the ID's place is not written in the error.
    const pasted = errorOf({ FACEBOOK_PAGE_ID: TOKEN, FACEBOOK_PAGE_TOKEN: TOKEN });
    expect(pasted).toContain("FACEBOOK_PAGE_ID must be the page's ID (digits only); the value set (64 characters) is not");
    expect(pasted).not.toContain(TOKEN);
    const spaced = 'EAAG' + 'z'.repeat(30) + ' ' + 'z'.repeat(10);
    const wrong = errorOf({ FACEBOOK_PAGE_ID: '102938475610293', FACEBOOK_PAGE_TOKEN: spaced });
    expect(wrong).toContain('FACEBOOK_PAGE_TOKEN does not look like a page token');
    expect(wrong).not.toContain('zzzzzzzzzz');
    expect(errorOf({ FACEBOOK_PAGE_ID: '123', FACEBOOK_PAGE_TOKEN: TOKEN })).toContain('FACEBOOK_PAGE_ID must be');
  });

  it('refuses a Graph API version not like v26.0', () => {
    for (const version of ['26.0', 'v26', 'latest', 'v2.0.1']) {
      expect(errorOf({ FACEBOOK_GRAPH_VERSION: version }), version).toContain('FACEBOOK_GRAPH_VERSION must be a Graph API version like v26.0');
    }
    // RV31-02: the token pasted there by mistake is not written in the error.
    const pasted = errorOf({ FACEBOOK_GRAPH_VERSION: TOKEN });
    expect(pasted).toContain('FACEBOOK_GRAPH_VERSION must be a Graph API version like v26.0; the value set (64 characters) is not');
    expect(pasted).not.toContain(TOKEN);
  });
});

describe('PUB-03 the Instagram account setting (ADR-035)', () => {
  // Made up for the test: the shape of a page token, not a real one.
  const TOKEN = 'EAAG' + 'w'.repeat(60);
  const page = { FACEBOOK_PAGE_ID: '102938475610293', FACEBOOK_PAGE_TOKEN: TOKEN };
  const errorOf = (env: Record<string, string>) => {
    try {
      loadConfig({ ...valid, ...env }, root);
    } catch (err) {
      return (err as Error).message;
    }
    return '';
  };

  it('is off when not set, and on with the page settings', () => {
    expect(loadConfig({ ...valid, ...page }, root).instagram).toBeNull();
    expect(loadConfig({ ...valid, ...page, INSTAGRAM_ACCOUNT_ID: ' 17841400000000001 ' }, root).instagram).toEqual({ accountId: '17841400000000001' });
  });

  it('needs the page ID and token, since Instagram is published with the page token', () => {
    expect(errorOf({ INSTAGRAM_ACCOUNT_ID: '17841400000000001' })).toContain('INSTAGRAM_ACCOUNT_ID needs FACEBOOK_PAGE_ID and FACEBOOK_PAGE_TOKEN');
  });

  it('refuses an ID that is not digits, without repeating it', () => {
    const pasted = errorOf({ ...page, INSTAGRAM_ACCOUNT_ID: TOKEN });
    expect(pasted).toContain("INSTAGRAM_ACCOUNT_ID must be the account's ID (digits only); the value set (64 characters) is not");
    expect(pasted).not.toContain(TOKEN);
  });
});

describe('PUB-04 the LinkedIn page setting', () => {
  it('is off when not set, and on with the page number', () => {
    expect(loadConfig(valid, root).linkedin).toBeNull();
    expect(loadConfig({ ...valid, LINKEDIN_PAGE_ID: ' 145502081 ' }, root).linkedin).toEqual({ pageId: '145502081' });
  });

  it('refuses a value that is not the number, such as the whole link, without repeating it', () => {
    const link = 'https://www.linkedin.com/company/145502081/admin/dashboard';
    expect(() => loadConfig({ ...valid, LINKEDIN_PAGE_ID: link }, root)).toThrow(`LINKEDIN_PAGE_ID must be the company page's number from its admin link (linkedin.com/company/<number>/admin); the value set (${link.length} characters) is not`);
  });
});

describe('PUB-05 the WhatsApp channel setting', () => {
  it('is off when not set, and on with the channel name as WhatsApp shows it', () => {
    expect(loadConfig(valid, root).whatsapp).toBeNull();
    expect(loadConfig({ ...valid, WHATSAPP_CHANNEL: ' Test Chanel ' }, root).whatsapp).toEqual({ channel: 'Test Chanel' });
    expect(loadConfig({ ...valid, WHATSAPP_CHANNEL: 'مناقصات مصر' }, root).whatsapp).toEqual({ channel: 'مناقصات مصر' });
  });

  it('refuses a name over 100 characters', () => {
    expect(() => loadConfig({ ...valid, WHATSAPP_CHANNEL: 'x'.repeat(101) }, root)).toThrow("WHATSAPP_CHANNEL must be the channel's name as WhatsApp shows it, on one line and at most 100 characters");
  });
});

describe('PUB-04 the daily limit settings (ADR-039)', () => {
  const errorOf = (env: Record<string, string>) => {
    try {
      loadConfig({ ...valid, ...env }, root);
    } catch (err) {
      return (err as Error).message;
    }
    return '';
  };

  it('is 2 for LinkedIn and WhatsApp and 10 for Instagram by default, and none for Telegram and Facebook unless set', () => {
    expect(loadConfig(valid, root).dailyLimits).toEqual({ instagram: 10, linkedin: 2, whatsapp: 2 });
    expect(loadConfig({ ...valid, DAILY_LIMIT_TELEGRAM: '8', DAILY_LIMIT_LINKEDIN: ' 3 ' }, root).dailyLimits).toEqual({ telegram: 8, instagram: 10, linkedin: 3, whatsapp: 2 });
  });

  it('refuses a limit outside 1 to 50', () => {
    expect(errorOf({ DAILY_LIMIT_LINKEDIN: '0' })).toContain('DAILY_LIMIT_LINKEDIN must be a whole number from 1 to 50, got "0"');
    expect(errorOf({ DAILY_LIMIT_INSTAGRAM: '51' })).toContain('DAILY_LIMIT_INSTAGRAM must be a whole number from 1 to 50, got "51"');
    expect(errorOf({ DAILY_LIMIT_FACEBOOK: 'many' })).toContain('DAILY_LIMIT_FACEBOOK must be a whole number from 1 to 50, got "many"');
  });

  it('refuses a limit the day\'s posts and the archive post do not fit under, so no approval is refused every day', () => {
    expect(errorOf({ DAILY_LIMIT_LINKEDIN: '1' })).toContain(
      'DAILY_LIMIT_LINKEDIN is 1, but linkedin gets 2 posts a day (POSTS_PER_DAY_LINKEDIN, the archive post): raise it, or post less there',
    );
    // Telegram's 09:00 digest is a post of its own.
    expect(errorOf({ DAILY_LIMIT_TELEGRAM: '4', EDUCATION_PLATFORMS: 'none' })).toContain('DAILY_LIMIT_TELEGRAM is 4, but telegram gets 5 posts a day (POSTS_PER_DAY_TELEGRAM, the digest, the archive post)');
    expect(errorOf({ DAILY_LIMIT_TELEGRAM: '5', EDUCATION_PLATFORMS: 'none' })).toBe('');
    // Without the archive there, one post fits under 1.
    expect(loadConfig({ ...valid, DAILY_LIMIT_LINKEDIN: '1', ARCHIVE_PLATFORMS: 'telegram,facebook,instagram,whatsapp' }, root).dailyLimits.linkedin).toBe(1);
    expect(errorOf({ DAILY_LIMIT_INSTAGRAM: '6', POSTS_PER_DAY_INSTAGRAM: '3', ARCHIVE_PLATFORMS: 'telegram', EDUCATION_PLATFORMS: 'none' })).toBe('');
  });

  it('EXT-01 counts each Instagram and Facebook post twice, with its story (ADR-052)', () => {
    const noLessons = { EDUCATION_PLATFORMS: 'none' };
    expect(errorOf({ ...noLessons, DAILY_LIMIT_INSTAGRAM: '7' })).toContain(
      'DAILY_LIMIT_INSTAGRAM is 7, but instagram gets 8 posts a day (POSTS_PER_DAY_INSTAGRAM, the archive post, each with its story): raise it, or post less there',
    );
    expect(errorOf({ ...noLessons, DAILY_LIMIT_INSTAGRAM: '8' })).toBe('');
    expect(errorOf({ ...noLessons, DAILY_LIMIT_FACEBOOK: '6', ARCHIVE_PLATFORMS: 'telegram' })).toBe('');
    expect(errorOf({ ...noLessons, DAILY_LIMIT_FACEBOOK: '5', ARCHIVE_PLATFORMS: 'telegram' })).toContain('DAILY_LIMIT_FACEBOOK is 5, but facebook gets 6 posts a day');
    // The digest has no image, so no story: Telegram's count does not double.
    expect(errorOf({ ...noLessons, DAILY_LIMIT_TELEGRAM: '5' })).toBe('');
  });

  it('EXT-04 counts the weekly educational post on its platforms, with its story (ADR-057)', () => {
    // Instagram's default 10 is its 3 posts, the archive and the educational post, each with its story.
    expect(errorOf({})).toBe('');
    expect(errorOf({ DAILY_LIMIT_INSTAGRAM: '9' })).toContain(
      'DAILY_LIMIT_INSTAGRAM is 9, but instagram gets 10 posts a day (POSTS_PER_DAY_INSTAGRAM, the archive post, the weekly educational post, each with its story): raise it, or post less there',
    );
    expect(errorOf({ DAILY_LIMIT_FACEBOOK: '8' })).toContain('DAILY_LIMIT_FACEBOOK is 8, but facebook gets 10 posts a day');
    expect(errorOf({ DAILY_LIMIT_FACEBOOK: '8', EDUCATION_PLATFORMS: 'telegram,instagram' })).toBe('');
    expect(errorOf({ DAILY_LIMIT_TELEGRAM: '5' })).toContain('telegram gets 6 posts a day (POSTS_PER_DAY_TELEGRAM, the digest, the archive post, the weekly educational post)');
  });
});

describe('APR-04 the kill switch setting', () => {
  it('is off by default, on with KILL_SWITCH=on, and refuses any other value', () => {
    expect(loadConfig(valid, root).killSwitch).toBe(false);
    expect(loadConfig({ ...valid, KILL_SWITCH: ' on ' }, root).killSwitch).toBe(true);
    expect(loadConfig({ ...valid, KILL_SWITCH: 'off' }, root).killSwitch).toBe(false);
    expect(() => loadConfig({ ...valid, KILL_SWITCH: 'yes' }, root)).toThrow('KILL_SWITCH must be "on" or "off", got "yes"');
  });
});

describe('ENV-04 the backup settings', () => {
  const outside = path.resolve('/tendershare-data');

  it('puts the copies in <DATA_DIR>/backups when BACKUP_DIR is not set, and says they are on this PC (ADR-028)', () => {
    const config = loadConfig({ ...valid, DATA_DIR: outside, BACKUP_DIR: ' ' }, root);
    expect(config.backup).toEqual({ dir: path.join(outside, 'backups'), keep: 14 });
    expect(backupWarning(config)).toBe(`The database copies go to ${path.join(outside, 'backups')}, on this PC with the database: set BACKUP_DIR in .env to a OneDrive folder or another drive`);
  });

  it('takes a folder outside the project, or inside data/, and warns of none outside DATA_DIR', () => {
    const elsewhere = path.resolve('/onedrive/tendershare');
    const config = loadConfig({ ...valid, BACKUP_DIR: elsewhere, BACKUP_KEEP: '30' }, root);
    expect(config.backup).toEqual({ dir: elsewhere, keep: 30 });
    expect(backupWarning(config)).toBeNull();
    expect(loadConfig({ ...valid, BACKUP_DIR: 'data/copies' }, root).backup.dir).toBe(path.join(root, 'data', 'copies'));
    expect(backupWarning(loadConfig({ ...valid, DATA_DIR: outside, BACKUP_DIR: 'data/copies' }, root))).toBeNull();
  });

  it('refuses a folder in the project outside data/, and a count outside 1 to 365', () => {
    expect(() => loadConfig({ ...valid, BACKUP_DIR: 'backups' }, root)).toThrow(`BACKUP_DIR must be inside the project's data folder or a folder outside the project, got "backups"`);
    // A name that only starts with dots is a folder inside the project, not its parent (RV25-01).
    expect(() => loadConfig({ ...valid, BACKUP_DIR: '..backups' }, root)).toThrow(/BACKUP_DIR must be inside the project's data folder/);
    expect(() => loadConfig({ ...valid, DATA_DIR: '..data' }, root)).toThrow(/DATA_DIR must be the project's data folder/);
    expect(loadConfig({ ...valid, BACKUP_DIR: '../tendershare-backups' }, root).backup.dir).toBe(path.resolve(root, '..', 'tendershare-backups'));
    expect(() => loadConfig({ ...valid, BACKUP_KEEP: '0' }, root)).toThrow('BACKUP_KEEP must be a whole number from 1 to 365, got "0"');
    expect(() => loadConfig({ ...valid, BACKUP_KEEP: '366' }, root)).toThrow(/BACKUP_KEEP/);
  });
});

describe('CNT-05 entity name setting', () => {
  it('accepts real and generic, real by default', () => {
    expect(loadConfig(valid, root).entityNameMode).toBe('real');
    expect(loadConfig({ ...valid, ENTITY_NAME_MODE: 'generic' }, root).entityNameMode).toBe('generic');
  });

  it('refuses any other value', () => {
    expect(() => loadConfig({ ...valid, ENTITY_NAME_MODE: 'hidden' }, root)).toThrow(/ENTITY_NAME_MODE/);
  });
});

describe('CNT-15 post design setting (ADR-060)', () => {
  it('takes the designs in turn by default, or fixes one, in either case', () => {
    expect(loadConfig(valid, root).postDesign).toBe('rotate');
    expect(loadConfig({ ...valid, POST_DESIGN: 'B' }, root).postDesign).toBe('b');
    expect(loadConfig({ ...valid, POST_DESIGN: 'c' }, root).postDesign).toBe('c');
  });

  it('refuses any other value', () => {
    expect(() => loadConfig({ ...valid, POST_DESIGN: 'D' }, root)).toThrow('POST_DESIGN must be rotate, A, B or C, got "D"');
  });
});

describe('CNT-16 image mode setting (ADR-059)', () => {
  it('CNT-16: makes the scene by default; full or template in any case', () => {
    expect(loadConfig(valid, root).imageMode).toBe('scene');
    expect(loadConfig({ ...valid, IMAGE_MODE: 'Full' }, root).imageMode).toBe('full');
    expect(loadConfig({ ...valid, IMAGE_MODE: 'template' }, root).imageMode).toBe('template');
  });

  it('CNT-16: refuses any other value', () => {
    expect(() => loadConfig({ ...valid, IMAGE_MODE: 'ai' }, root)).toThrow('IMAGE_MODE must be full, scene or template, got "ai"');
  });
});

describe('CNT-17 caption mode setting (ADR-059, ADR-062)', () => {
  const KEY = 'sk-proj-TESTKEY1234567890abcdef';

  it('CNT-17: is the template by default; ai in any case', () => {
    expect(loadConfig(valid, root).captionMode).toBe('template');
    expect(loadConfig({ ...valid, CAPTION_MODE: 'AI' }, root).captionMode).toBe('ai');
    expect(() => loadConfig({ ...valid, CAPTION_MODE: 'full' }, root)).toThrow('CAPTION_MODE must be ai or template, got "full"');
  });

  it('CNT-17: reads the text model and the daily cap with the same key; gpt-6.1-terra and 30 by default; off without a key or with 0', () => {
    expect(loadConfig({ ...valid, OPENAI_API_KEY: KEY }, root).captions).toEqual({ apiKey: KEY, model: 'gpt-6.1-terra', perDay: 30 });
    expect(loadConfig({ ...valid, OPENAI_API_KEY: KEY, OPENAI_CAPTION_MODEL: 'gpt-6-luna', OPENAI_CAPTIONS_PER_DAY: '12' }, root).captions).toEqual({ apiKey: KEY, model: 'gpt-6-luna', perDay: 12 });
    expect(loadConfig(valid, root).captions).toBeNull();
    expect(loadConfig({ ...valid, OPENAI_API_KEY: KEY, OPENAI_CAPTIONS_PER_DAY: '0' }, root).captions).toBeNull();
    // The images' cap of 0 leaves the captions on, and the other way round.
    expect(loadConfig({ ...valid, OPENAI_API_KEY: KEY, OPENAI_IMAGES_PER_DAY: '0' }, root).captions).not.toBeNull();
  });

  it('CNT-17: refuses a model name that is not one word and a cap outside 0 to 200', () => {
    for (const [env, problem] of [
      [{ OPENAI_CAPTION_MODEL: 'gpt 6' }, 'OPENAI_CAPTION_MODEL must be a model name like gpt-6.1-terra, got "gpt 6"'],
      [{ OPENAI_CAPTIONS_PER_DAY: '201' }, 'OPENAI_CAPTIONS_PER_DAY must be a whole number from 0 to 200, got "201"'],
    ] as const) {
      expect(() => loadConfig({ ...valid, OPENAI_API_KEY: KEY, ...env }, root), JSON.stringify(env)).toThrow(problem);
    }
  });
});

describe('ENG-01 comment settings', () => {
  const KEY = 'sk-proj-TESTKEY1234567890abcdef';

  it('ENG-01: reads the comments every 5 minutes by default, 0 for never, and refuses more than 30', () => {
    expect(loadConfig(valid, root).comments.everyMinutes).toBe(5);
    expect(loadConfig({ ...valid, COMMENTS_EVERY_MINUTES: '15' }, root).comments.everyMinutes).toBe(15);
    expect(loadConfig({ ...valid, COMMENTS_EVERY_MINUTES: '0' }, root).comments.everyMinutes).toBe(0);
    expect(() => loadConfig({ ...valid, COMMENTS_EVERY_MINUTES: '31' }, root)).toThrow('COMMENTS_EVERY_MINUTES must be a whole number from 0 to 30, got "31"');
    expect(() => loadConfig({ ...valid, COMMENTS_EVERY_MINUTES: '2.5' }, root)).toThrow('COMMENTS_EVERY_MINUTES must be a whole number');
  });

  it("ENG-01: sorts with the key and OPENAI_COMMENT_MODEL, the captions' model by default; kept unsorted without a key", () => {
    expect(loadConfig(valid, root).comments.sort).toBeNull();
    expect(loadConfig({ ...valid, OPENAI_API_KEY: KEY }, root).comments.sort).toEqual({ apiKey: KEY, model: 'gpt-6.1-terra' });
    expect(loadConfig({ ...valid, OPENAI_API_KEY: KEY, OPENAI_CAPTION_MODEL: 'gpt-6-luna' }, root).comments.sort).toEqual({ apiKey: KEY, model: 'gpt-6-luna' });
    expect(loadConfig({ ...valid, OPENAI_API_KEY: KEY, OPENAI_COMMENT_MODEL: 'gpt-6-mini' }, root).comments.sort).toEqual({ apiKey: KEY, model: 'gpt-6-mini' });
    // The captions' cap of 0 leaves the sorting on.
    expect(loadConfig({ ...valid, OPENAI_API_KEY: KEY, OPENAI_CAPTIONS_PER_DAY: '0' }, root).comments.sort).not.toBeNull();
    expect(() => loadConfig({ ...valid, OPENAI_COMMENT_MODEL: 'gpt 6' }, root)).toThrow('OPENAI_COMMENT_MODEL must be a model name like gpt-6.1-terra, got "gpt 6"');
  });
});

describe('APR-15 approval setting', () => {
  // Made up for the test: the shape of a BotFather token, not a real one.
  const TOKEN = `123456789:${'A'.repeat(35)}`;

  it('APR-15: posts wait for approval by default; APPROVAL=off approves them by itself; any other value is refused', () => {
    const bot = { TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_CHAT_IDS: '111222333' };
    expect(loadConfig(valid, root).approval).toBe(true);
    expect(loadConfig({ ...valid, APPROVAL: 'on' }, root).approval).toBe(true);
    expect(loadConfig({ ...valid, ...bot, APPROVAL: 'off' }, root).approval).toBe(false);
    expect(() => loadConfig({ ...valid, APPROVAL: 'Off' }, root)).toThrow('APPROVAL must be "on" or "off", got "Off"');
  });

  it('APR-15: APPROVAL=off needs the bot and a chat, so each post that goes out by itself reaches the admin with its delete button', () => {
    const needs = 'APPROVAL=off needs TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_IDS';
    expect(() => loadConfig({ ...valid, APPROVAL: 'off' }, root)).toThrow(needs);
    expect(() => loadConfig({ ...valid, APPROVAL: 'off', TELEGRAM_BOT_TOKEN: TOKEN }, root)).toThrow(needs);
    expect(() => loadConfig({ ...valid, APPROVAL: 'off', TELEGRAM_CHAT_IDS: '111222333' }, root)).toThrow(needs);
  });
});

describe('ENG-02 reply settings', () => {
  it('ENG-02: replies wait for the approval by default; REPLY_APPROVAL=off sends them at once; any other value is refused', () => {
    expect(loadConfig(valid, root).comments.replies.approval).toBe(true);
    expect(loadConfig({ ...valid, REPLY_APPROVAL: 'on' }, root).comments.replies.approval).toBe(true);
    expect(loadConfig({ ...valid, REPLY_APPROVAL: 'off' }, root).comments.replies.approval).toBe(false);
    expect(() => loadConfig({ ...valid, REPLY_APPROVAL: 'no' }, root)).toThrow('REPLY_APPROVAL must be "on" or "off", got "no"');
  });

  it('ENG-02: the AI answers 30 questions a day by default, 0 to 200', () => {
    expect(loadConfig(valid, root).comments.replies.perDay).toBe(30);
    expect(loadConfig({ ...valid, OPENAI_REPLIES_PER_DAY: '0' }, root).comments.replies.perDay).toBe(0);
    expect(loadConfig({ ...valid, OPENAI_REPLIES_PER_DAY: '200' }, root).comments.replies.perDay).toBe(200);
    expect(() => loadConfig({ ...valid, OPENAI_REPLIES_PER_DAY: '201' }, root)).toThrow('OPENAI_REPLIES_PER_DAY must be a whole number from 0 to 200, got "201"');
    expect(() => loadConfig({ ...valid, OPENAI_REPLIES_PER_DAY: '1.5' }, root)).toThrow('OPENAI_REPLIES_PER_DAY must be a whole number');
  });
});

describe('ENG-04 LinkedIn comment settings', () => {
  it('ENG-04: LinkedIn takes 5 replies and deletes a day by default, 0 to 50', () => {
    expect(loadConfig(valid, root).comments.linkedinPerDay).toBe(5);
    expect(loadConfig({ ...valid, LINKEDIN_ACTIONS_PER_DAY: '0' }, root).comments.linkedinPerDay).toBe(0);
    expect(loadConfig({ ...valid, LINKEDIN_ACTIONS_PER_DAY: '50' }, root).comments.linkedinPerDay).toBe(50);
    expect(() => loadConfig({ ...valid, LINKEDIN_ACTIONS_PER_DAY: '51' }, root)).toThrow('LINKEDIN_ACTIONS_PER_DAY must be a whole number from 0 to 50, got "51"');
  });

  it('ENG-09: LinkedIn comments are read once a day by default, 0 to 2', () => {
    expect(loadConfig(valid, root).comments.linkedinReadsPerDay).toBe(1);
    expect(loadConfig({ ...valid, LINKEDIN_COMMENT_READS_PER_DAY: '0' }, root).comments.linkedinReadsPerDay).toBe(0);
    expect(loadConfig({ ...valid, LINKEDIN_COMMENT_READS_PER_DAY: '2' }, root).comments.linkedinReadsPerDay).toBe(2);
    expect(() => loadConfig({ ...valid, LINKEDIN_COMMENT_READS_PER_DAY: '3' }, root)).toThrow('LINKEDIN_COMMENT_READS_PER_DAY must be a whole number from 0 to 2, got "3"');
  });
});

describe('CNT-01 selection settings', () => {
  it('reads the counts per platform, the digest size and the skipped types', () => {
    const config = loadConfig(
      { ...valid, POSTS_PER_DAY_FACEBOOK: '2', POSTS_PER_DAY_LINKEDIN: '0', TELEGRAM_DIGEST_SIZE: '3', SKIPPED_TENDER_TYPES: ' استدراك , نتيجة ,, ممارسة ' },
      root,
    );
    expect(config.postsPerDay).toEqual({ telegram: 3, facebook: 2, instagram: 3, linkedin: 0, whatsapp: 1 });
    expect(config.digestSize).toBe(3);
    expect(config.skippedTenderTypes).toEqual(['استدراك', 'نتيجة', 'ممارسة']);
  });

  it('refuses a count outside 0 to 10 and a digest outside 3 to 5', () => {
    for (const [name, text] of [
      ['POSTS_PER_DAY_TELEGRAM', '11'],
      ['POSTS_PER_DAY_INSTAGRAM', '-1'],
      ['POSTS_PER_DAY_WHATSAPP', '1.5'],
      ['TELEGRAM_DIGEST_SIZE', '2'],
      ['TELEGRAM_DIGEST_SIZE', '6'],
    ] as const) {
      expect(() => loadConfig({ ...valid, [name]: text }, root), `${name}=${text}`).toThrow(new RegExp(name));
    }
  });
});

describe('CNT-10 post times', () => {
  it("reads each platform's times, comma separated", () => {
    const config = loadConfig({ ...valid, POST_TIMES_LINKEDIN: ' 09:15 ', POST_TIMES_FACEBOOK: '08:00, 13:00 ,21:45,' }, root);
    expect(config.postTimes.linkedin).toEqual(['09:15']);
    expect(config.postTimes.facebook).toEqual(['08:00', '13:00', '21:45']);
  });

  it('refuses a time that is not HH:MM, times out of order or twice, and fewer times than posts', () => {
    for (const [env, problem] of [
      [{ POST_TIMES_TELEGRAM: '10:00,9:30,20:00' }, /POST_TIMES_TELEGRAM must be times like 10:00 .* got "9:30"/],
      [{ POST_TIMES_TELEGRAM: '10:00,24:00,20:00' }, /got "24:00"/],
      [{ POST_TIMES_INSTAGRAM: '14:30,10:00,20:00' }, /POST_TIMES_INSTAGRAM must list its times earliest first, each once/],
      [{ POST_TIMES_FACEBOOK: '10:00,10:00,20:00' }, /POST_TIMES_FACEBOOK must list its times earliest first, each once/],
      [{ POST_TIMES_FACEBOOK: '10:00,14:30' }, /POST_TIMES_FACEBOOK has 2 times but POSTS_PER_DAY_FACEBOOK is 3/],
      [{ POSTS_PER_DAY_WHATSAPP: '2' }, /POST_TIMES_WHATSAPP has 1 times but POSTS_PER_DAY_WHATSAPP is 2/],
    ] as const) {
      expect(() => loadConfig({ ...valid, ...env }, root), JSON.stringify(env)).toThrow(problem);
    }
  });

  it('allows more times than posts, and no times for a platform with no posts', () => {
    expect(loadConfig({ ...valid, POSTS_PER_DAY_LINKEDIN: '0', POST_TIMES_LINKEDIN: ' ', POST_TIMES_WHATSAPP: '10:00,18:00' }, root).postTimes).toMatchObject({
      linkedin: ['10:00'],
      whatsapp: ['10:00', '18:00'],
    });
    expect(loadConfig({ ...valid, POSTS_PER_DAY_LINKEDIN: '0', POST_TIMES_LINKEDIN: ',' }, root).postTimes.linkedin).toEqual([]);
  });
});

describe('CNT-07 the share of paid teasers', () => {
  it('makes every third post a teaser by default, and reads PAID_EVERY', () => {
    expect(loadConfig(valid, root).paidEvery).toBe(3);
    expect(loadConfig({ ...valid, PAID_EVERY: ' 4 ' }, root).paidEvery).toBe(4);
    expect(loadConfig({ ...valid, PAID_EVERY: '0' }, root).paidEvery).toBe(0);
  });

  it('refuses a PAID_EVERY that is not a whole number from 0 to 10', () => {
    for (const bad of ['-1', '11', '2.5', 'third']) {
      expect(() => loadConfig({ ...valid, PAID_EVERY: bad }, root), bad).toThrow(`PAID_EVERY must be a whole number from 0 to 10, got "${bad}"`);
    }
  });
});

describe('CNT-08 archive post settings', () => {
  it('reads the platforms, in the usual order, the times and the fewest tenders', () => {
    const config = loadConfig({ ...valid, ARCHIVE_PLATFORMS: ' WhatsApp, telegram ,', ARCHIVE_FROM: '09:30', ARCHIVE_MIN_TENDERS: '1' }, root);
    expect(config.archive).toEqual({ platforms: ['telegram', 'whatsapp'], from: '09:30', minTenders: 1 });
  });

  it('CNT-21 an ARCHIVE_UNTIL left in .env is not read and not refused, whatever its value: it is said at start', () => {
    for (const until of ['15:00', '23:30', '25:00']) {
      const config = loadConfig({ ...valid, ARCHIVE_FROM: '16:00', ARCHIVE_UNTIL: until }, root);
      expect(config.archive).toEqual({ platforms: ['telegram', 'facebook', 'instagram', 'linkedin', 'whatsapp'], from: '16:00', minTenders: 50 });
      expect(config.ignored).toEqual([expect.stringMatching(/^ARCHIVE_UNTIL in \.env is no longer read: .*CNT-21/)]);
    }
    expect(loadConfig(valid, root).ignored).toEqual([]);
  });

  it('refuses an unknown platform, a time that is not HH:MM and a count out of range', () => {
    for (const [env, problem] of [
      [{ ARCHIVE_PLATFORMS: 'telegram,twitter' }, /ARCHIVE_PLATFORMS must name platforms from telegram, facebook, instagram, linkedin, whatsapp, got "twitter"/],
      [{ ARCHIVE_PLATFORMS: ' , ' }, 'ARCHIVE_PLATFORMS must name at least one platform'],
      [{ ARCHIVE_FROM: '8:00' }, /ARCHIVE_FROM must be a time like 08:00, got "8:00"/],
      [{ ARCHIVE_MIN_TENDERS: '0' }, /ARCHIVE_MIN_TENDERS must be a whole number from 1 to 10000/],
    ] as const) {
      expect(() => loadConfig({ ...valid, ...env }, root), JSON.stringify(env)).toThrow(problem);
    }
  });
});

describe('EXT-04 the educational post settings (ADR-057)', () => {
  it('EXT-04 reads the platforms in the usual order, the weekday, the time, the link and the cost a day', () => {
    const config = loadConfig(
      { ...valid, EDUCATION_PLATFORMS: ' Instagram, telegram ', EDUCATION_DAY: ' Saturday ', EDUCATION_TIME: '08:00', EDUCATION_URL: 'https://www.tenderegypt.com/ar/pricing', EDUCATION_DAILY_COST: ' 7 ' },
      root,
    );
    expect(config.education).toEqual({ platforms: ['telegram', 'instagram'], weekday: 6, time: '08:00', url: 'https://www.tenderegypt.com/ar/pricing', dailyCost: 7 });
    expect(loadConfig({ ...valid, EDUCATION_PLATFORMS: 'none', EDUCATION_DAY: 'sunday' }, root).education).toMatchObject({ platforms: [], weekday: 0 });
  });

  it('EXT-04 refuses an unknown platform or day, a time before 08:00, a link that is not http and a cost out of range', () => {
    for (const [env, problem] of [
      [{ EDUCATION_PLATFORMS: 'telegram,twitter' }, /EDUCATION_PLATFORMS .*twitter/],
      [{ EDUCATION_PLATFORMS: ',,,' }, /EDUCATION_PLATFORMS must name at least one platform, or be "none", got ",,,"/],
      [{ EDUCATION_DAY: 'tues' }, /EDUCATION_DAY .*tues/],
      [{ EDUCATION_TIME: '7:30' }, /EDUCATION_TIME must be a time like 08:00/],
      [{ EDUCATION_TIME: '07:59' }, /EDUCATION_TIME must be 08:00 or later/],
      [{ EDUCATION_URL: 'tenderegypt.com' }, /EDUCATION_URL/],
      [{ EDUCATION_DAILY_COST: '0' }, /EDUCATION_DAILY_COST must be a whole number from 1 to 1000/],
      [{ EDUCATION_DAILY_COST: '9.5' }, /EDUCATION_DAILY_COST must be a whole number from 1 to 1000/],
    ] as const) {
      expect(() => loadConfig({ ...valid, ...env }, root), JSON.stringify(env)).toThrow(problem);
    }
  });
});

describe('EXT-04 review batch 64', () => {
  it('EXT-04 RV64-04: the educational post goes only to Telegram, Facebook and Instagram, whatever the limits', () => {
    for (const p of ['linkedin', 'whatsapp']) {
      expect(() => loadConfig({ ...valid, EDUCATION_PLATFORMS: `telegram,${p}`, DAILY_LIMIT_LINKEDIN: '9', DAILY_LIMIT_WHATSAPP: '9' }, root)).toThrow(
        `EDUCATION_PLATFORMS must name platforms from telegram, facebook, instagram (ADR-057), or be "none", got "${p}"`,
      );
    }
  });

  it('EXT-04 RV64-05: a list with no platform in it is refused, not read as "none"', () => {
    for (const text of [',,,', ' , ']) expect(() => loadConfig({ ...valid, EDUCATION_PLATFORMS: text }, root)).toThrow(/EDUCATION_PLATFORMS must name at least one platform/);
  });
});

describe('CNT-09 the post image settings (ADR-026)', () => {
  const KEY = 'sk-proj-TESTKEY1234567890abcdef';

  it('reads the key, the model, the quality and the daily cap; gpt-image-2, medium and 10 by default', () => {
    expect(loadConfig({ ...valid, OPENAI_API_KEY: ` ${KEY} ` }, root).images).toEqual({ apiKey: KEY, model: 'gpt-image-2', quality: 'medium', perDay: 10 });
    expect(
      loadConfig({ ...valid, OPENAI_API_KEY: KEY, OPENAI_IMAGE_MODEL: 'gpt-image-1.5', OPENAI_IMAGE_QUALITY: 'low', OPENAI_IMAGES_PER_DAY: '25' }, root).images,
    ).toEqual({ apiKey: KEY, model: 'gpt-image-1.5', quality: 'low', perDay: 25 });
  });

  it('is off without a key or with a cap of 0: every post takes a library image', () => {
    expect(loadConfig({ ...valid, OPENAI_API_KEY: ' ' }, root).images).toBeNull();
    expect(loadConfig({ ...valid, OPENAI_API_KEY: KEY, OPENAI_IMAGES_PER_DAY: '0' }, root).images).toBeNull();
  });

  it('refuses an unknown quality, a model name that is not one word, and a cap outside 0 to 100', () => {
    for (const [env, problem] of [
      [{ OPENAI_IMAGE_QUALITY: 'ultra' }, 'OPENAI_IMAGE_QUALITY must be one of low, medium, high, auto, got "ultra"'],
      [{ OPENAI_IMAGE_MODEL: 'gpt image 2' }, 'OPENAI_IMAGE_MODEL must be a model name like gpt-image-2, got "gpt image 2"'],
      [{ OPENAI_IMAGES_PER_DAY: '101' }, 'OPENAI_IMAGES_PER_DAY must be a whole number from 0 to 100, got "101"'],
      [{ OPENAI_IMAGES_PER_DAY: '-1' }, 'OPENAI_IMAGES_PER_DAY must be a whole number from 0 to 100, got "-1"'],
    ] as const) {
      expect(() => loadConfig({ ...valid, OPENAI_API_KEY: KEY, ...env }, root), JSON.stringify(env)).toThrow(problem);
    }
  });

  it('refuses a key with a space in it without repeating the key', () => {
    const wrong = 'sk-proj-SECRET part';
    try {
      loadConfig({ ...valid, OPENAI_API_KEY: wrong }, root);
      expect.unreachable();
    } catch (err) {
      expect((err as ConfigError).problems).toEqual(['OPENAI_API_KEY must be one word, with no spaces']);
      expect((err as Error).message).not.toContain('SECRET');
    }
  });
});

describe('SRC-03 contract check settings', () => {
  const urls = { CHECK_LEGACY_URL: 'http://localhost/Laravel6/public/', CHECK_NEW_URL: 'http://127.0.0.1:8000' };

  it('reads both systems, each secret falling back to SOCIAL_API_SECRET', () => {
    expect(loadCheckConfig({ ...urls, SOCIAL_API_SECRET: 's', CHECK_NEW_SECRET: 'n', CHECK_NEW_SITE_URL: 'https://new.tenderegypt.test/' })).toEqual({
      legacy: { url: 'http://localhost/Laravel6/public', secret: 's', site: null },
      new: { url: 'http://127.0.0.1:8000', secret: 'n', site: 'https://new.tenderegypt.test' },
    });
  });

  it('reports every missing or wrong setting at once', () => {
    try {
      loadCheckConfig({ CHECK_NEW_URL: 'ftp://x' });
      expect.unreachable();
    } catch (err) {
      expect((err as ConfigError).problems).toEqual([
        'CHECK_LEGACY_URL is required',
        'CHECK_LEGACY_SECRET (or SOCIAL_API_SECRET) is required',
        'CHECK_NEW_URL must be a whole http:// or https:// address, got "ftp://x"',
        'CHECK_NEW_SECRET (or SOCIAL_API_SECRET) is required',
      ]);
    }
  });

  it('refuses a site address that is not a whole http address', () => {
    expect(() => loadCheckConfig({ ...urls, SOCIAL_API_SECRET: 's', CHECK_LEGACY_SITE_URL: 'tenderegypt.com' })).toThrow(/CHECK_LEGACY_SITE_URL must be/);
  });

  it('refuses the same address for both systems', () => {
    expect(() => loadCheckConfig({ CHECK_LEGACY_URL: 'http://a.test/', CHECK_NEW_URL: 'http://a.test', SOCIAL_API_SECRET: 's' })).toThrow(/the same address/);
  });
});

describe('CNT-11 the links and names to follow', () => {
  it('CNT-11 is empty for every platform when not set', () => {
    const { follow } = loadConfig(valid, root);
    expect(Object.keys(follow)).toEqual(['telegram', 'facebook', 'instagram', 'linkedin', 'whatsapp']);
    for (const p of Object.values(follow)) expect(p).toEqual({ url: null, name: null });
  });

  it("CNT-11 reads each platform's link and account name, trimmed", () => {
    const config = loadConfig({ ...valid, FOLLOW_TELEGRAM: ' https://t.me/TenderEgyptEG ', FOLLOW_NAME_TELEGRAM: ' @TenderEgyptEG', FOLLOW_NAME_INSTAGRAM: '@tenderegypt' }, root);
    expect(config.follow.telegram).toEqual({ url: 'https://t.me/TenderEgyptEG', name: '@TenderEgyptEG' });
    expect(config.follow.instagram).toEqual({ url: null, name: '@tenderegypt' });
    expect(config.follow.facebook).toEqual({ url: null, name: null });
  });

  it('CNT-11 refuses a link that is not a whole http:// or https:// address', () => {
    expect(() => loadConfig({ ...valid, FOLLOW_FACEBOOK: 'facebook.com/TenderEgypt' }, root)).toThrow('FOLLOW_FACEBOOK must be a whole http:// or https:// address, got "facebook.com/TenderEgypt"');
    // RV56-02: URL would mend these, but the line would show them as written.
    expect(() => loadConfig({ ...valid, FOLLOW_FACEBOOK: 'https:facebook.com/TenderEgypt' }, root)).toThrow('FOLLOW_FACEBOOK must be a whole http:// or https:// address, got "https:facebook.com/TenderEgypt"');
    expect(() => loadConfig({ ...valid, FOLLOW_LINKEDIN: 'https://www.linkedin.com/company/tender egypt' }, root)).toThrow('FOLLOW_LINKEDIN must be a whole http:// or https:// address');
  });

  it('CNT-20 reads the page listing every platform, trimmed; unset or empty, there is none', () => {
    expect(loadConfig({ ...valid, FOLLOW_HUB: ' https://linktr.ee/tenderegypt ' }, root).follow.hub).toBe('https://linktr.ee/tenderegypt');
    expect(loadConfig(valid, root).follow.hub).toBeUndefined();
    expect(loadConfig({ ...valid, FOLLOW_HUB: '' }, root).follow.hub).toBeUndefined();
  });

  it('CNT-20 refuses at start a page that is not a whole http:// or https:// address', () => {
    expect(() => loadConfig({ ...valid, FOLLOW_HUB: 'linktr.ee/tenderegypt' }, root)).toThrow('FOLLOW_HUB must be a whole http:// or https:// address, got "linktr.ee/tenderegypt"');
    expect(() => loadConfig({ ...valid, FOLLOW_HUB: 'https://linktr.ee/tender egypt' }, root)).toThrow('FOLLOW_HUB must be a whole http:// or https:// address');
    // RV80-01: URL would mend these (an empty host before the path, backslashes), but the caption shows them as written.
    for (const bad of ['https:///linktr.ee/tenderegypt', 'https:\\\\linktr.ee\\tenderegypt', 'https://\\linktr.ee/tenderegypt', 'https://linktr.ee\\tenderegypt', 'https://?x', 'https://#x']) {
      expect(() => loadConfig({ ...valid, FOLLOW_HUB: bad }, root), bad).toThrow('FOLLOW_HUB must be a whole http:// or https:// address');
    }
    expect(loadConfig({ ...valid, FOLLOW_HUB: 'http://linktr.ee/tenderegypt?utm=x#top' }, root).follow.hub).toBe('http://linktr.ee/tenderegypt?utm=x#top');
  });
});

describe('FIX-25 the comments lines of the start log', () => {
  type Settings = Parameters<typeof commentsStartLines>[0];
  const settings = (platforms: { telegram?: boolean; facebook?: boolean; instagram?: boolean; linkedin?: boolean }, reads: number, cap = 5): Settings =>
    ({
      telegram: platforms.telegram ? { channel: '@channel' } : null,
      facebook: platforms.facebook ? {} : null,
      instagram: platforms.instagram ? {} : null,
      linkedin: platforms.linkedin ? {} : null,
      comments: { everyMinutes: 5, linkedinReadsPerDay: reads, linkedinPerDay: cap },
    }) as unknown as Settings;

  it('names LinkedIn only in its own line, whatever its reads a day (FIX-25)', () => {
    const all = { telegram: true, facebook: true, instagram: true, linkedin: true };
    expect(commentsStartLines(settings(all, 0))).toEqual([
      'Comments read every 5 minutes on Telegram, Facebook, Instagram',
      "LinkedIn's comments are not read (LINKEDIN_COMMENT_READS_PER_DAY is 0); at most 5 replies and deletes there a day (LINKEDIN_ACTIONS_PER_DAY)",
    ]);
    expect(commentsStartLines(settings(all, 2, 0))).toEqual([
      'Comments read every 5 minutes on Telegram, Facebook, Instagram',
      "LinkedIn's comments read in the program's browser 2 times a day, at random times from 10:00 to 22:00 (LINKEDIN_COMMENT_READS_PER_DAY); no replies or deletes there (LINKEDIN_ACTIONS_PER_DAY is 0)",
    ]);
  });

  it('gives no "every N minutes" line when LinkedIn is the only platform (FIX-25)', () => {
    expect(commentsStartLines(settings({ linkedin: true }, 1))).toEqual([
      "LinkedIn's comments read in the program's browser once a day, at random times from 10:00 to 22:00 (LINKEDIN_COMMENT_READS_PER_DAY); at most 5 replies and deletes there a day (LINKEDIN_ACTIONS_PER_DAY)",
    ]);
    expect(commentsStartLines(settings({ telegram: true }, 1))).toEqual(['Comments read every 5 minutes on Telegram']);
  });
});
