import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../src/config.ts';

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

describe('CNT-05 entity name setting', () => {
  it('accepts real and generic, real by default', () => {
    expect(loadConfig(valid, root).entityNameMode).toBe('real');
    expect(loadConfig({ ...valid, ENTITY_NAME_MODE: 'generic' }, root).entityNameMode).toBe('generic');
  });

  it('refuses any other value', () => {
    expect(() => loadConfig({ ...valid, ENTITY_NAME_MODE: 'hidden' }, root)).toThrow(/ENTITY_NAME_MODE/);
  });
});
