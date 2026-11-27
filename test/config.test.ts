import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ConfigError, loadCheckConfig, loadConfig } from '../src/config.ts';

const root = path.resolve('/tendershare');
const valid = { SITE_API_URL: 'https://example.test/', SOCIAL_API_SECRET: 'test-secret' };

describe('ENV-01 settings', () => {
  it('reads the required settings and fills the defaults', () => {
    const config = loadConfig(valid, root);
    expect(config).toEqual({
      siteApiUrl: 'https://example.test',
      socialApiSecret: 'test-secret',
      dataDir: path.join(root, 'data'),
      boardPort: 4300,
      entityNameMode: 'real',
      postsPerDay: { telegram: 3, facebook: 3, instagram: 3, linkedin: 1, whatsapp: 1 },
      digestSize: 5,
      skippedTenderTypes: ['استدراك', 'نتيجة'],
      telegram: null,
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
    expect(config.telegram).toEqual({ token: TOKEN, chatIds: ['111222333', '-1001234567890'] });
  });

  it('is off with neither, on with a token alone, and refuses chat IDs without a token', () => {
    expect(loadConfig({ ...valid, TELEGRAM_BOT_TOKEN: ' ', TELEGRAM_CHAT_IDS: '' }, root).telegram).toBeNull();
    // A token alone starts the bot answering no chat, so the admin can find their chat ID in the log.
    expect(loadConfig({ ...valid, TELEGRAM_BOT_TOKEN: TOKEN }, root).telegram).toEqual({ token: TOKEN, chatIds: [] });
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

describe('CNT-05 entity name setting', () => {
  it('accepts real and generic, real by default', () => {
    expect(loadConfig(valid, root).entityNameMode).toBe('real');
    expect(loadConfig({ ...valid, ENTITY_NAME_MODE: 'generic' }, root).entityNameMode).toBe('generic');
  });

  it('refuses any other value', () => {
    expect(() => loadConfig({ ...valid, ENTITY_NAME_MODE: 'hidden' }, root)).toThrow(/ENTITY_NAME_MODE/);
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
