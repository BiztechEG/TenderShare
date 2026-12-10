import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { CaptionMode, Config, ImageMode } from '../config.ts';
import { CAPTION_LIMITS, captionOver } from '../engine/caption-limits.ts';
import type { Db } from '../engine/db/database.ts';
import type { Logger } from '../engine/logger.ts';
import { PLATFORMS, type Platform } from '../engine/platforms.ts';
import type { IdeaActions } from '../engine/posts/actions.ts';
import type { NewContent, Post, Posts, ReadyPost } from '../engine/posts/posts.ts';
import { AI_CAPTION_NOTE, type AiCaptions, CAPTION_FALLBACK_NOTES, NO_AI_CAPTIONS, OPENING_CHECK_NOTES } from './content/ai-captions.ts';
import { buildAltText, buildCaption, buildDigestCaption, captionFor, followLine, HiddenFieldsError, trackedUrl } from './content/caption.ts';
import { selectTenders, WINDOW_DAYS } from './content/select.ts';
import { addDays, inCairo } from './dates.ts';
import { APPROVAL_CLOSES_BEFORE_MINUTES } from './kinds.ts';
import { LIBRARY_DIR } from './render/check-images.ts';
import { createDesigns, type Design, DESIGN_NAMES, type Designs } from './render/designs.ts';
import { createRenderer, feedHtml, fullHtml, RenderError, type Renderer, STORY_SIZE, storyHtml } from './render/feed.ts';
import { type Fallback, type GeneratedImages, NO_GENERATED_IMAGES } from './render/generated-images.ts';
import { chooseSectorImage, readImageLibrary, recordImageUse } from './render/sector-images.ts';
import { fetchDone } from './site/daily-fetch.ts';
import type { Tender } from './site/tender.ts';

export interface DayPostsOptions {
  db: Db;
  posts: Posts;
  log: Logger;
  dataDir: string;
  /** `digestSize`: the 09:00 Telegram digest's tenders (PUB-01); none when left out or 0 */
  rules: Pick<Config, 'postsPerDay' | 'postTimes' | 'paidEvery' | 'skippedTenderTypes' | 'entityNameMode'> & { digestSize?: number; follow?: Config['follow'] };
  /** The sector image library (CNT-04); assets/sectors by default */
  libraryDir?: string;
  /** Each post's own image from the image API (CNT-09); none by default, so every post takes a library image */
  images?: GeneratedImages;
  /** Opens the browser that renders the posts; Playwright's Chromium by default */
  renderer?: () => Promise<Renderer>;
  now?: () => Date;
  /** Each post's design (CNT-15, ADR-060); the three in turn by default */
  designs?: Designs;
  /** What makes a post's image (CNT-16, ADR-059); the AI's scene under the design's text by default */
  imageMode?: ImageMode;
  /** What writes a tender post's caption (CNT-17, ADR-062); the template by default */
  captionMode?: CaptionMode;
  /** The captions' opening from the text API with `ai` (CNT-17); none by default, so every caption is the template's */
  captions?: AiCaptions;
}

/** What a post's image shows: a generated image, or a library one and why (ADR-026) */
interface Picture {
  /** The file the post shows; null for the plain placeholder */
  file: string | null;
  /** The library image, relative to the library; null when the image is generated */
  library: string | null;
  generated: string | null;
  fallback: Fallback | null;
  /** What made it (CNT-16): the AI all of it, the AI's scene, or the template with a library image */
  mode: ImageMode;
}

/** The board's and the bot's note on a post whose image came from the library (ADR-026) */
export const FALLBACK_NOTES: Record<Fallback, string> = {
  off: 'صورة من المكتبة: OpenAI مقفول (مفيش مفتاح أو الحد اليومي صفر)',
  cap: 'صورة من المكتبة: صور النهارده من OpenAI خلصت',
  failed: 'صورة من المكتبة: OpenAI ماردش بصورة',
};

/** The board's and the bot's note on what made a post's image (CNT-16, ADR-059); an AI-written one is checked first */
export const MODE_NOTES: Record<ImageMode, string> = {
  full: '⚠️ الصورة كلها AI: راجع الكلام والأرقام اللي عليها قبل الموافقة',
  scene: '🤖 مشهد AI',
  template: '🖼️ القالب بصورة من المكتبة',
};

export interface DayPosts {
  /**
   * Makes today's posts once its fetch has succeeded (CNT-10): the best tenders by CNT-01's rules, each with its
   * captions, its image and a time per platform; every n-th is a paid tender's teaser (CNT-07, ADR-024). Null when there is nothing to do (no fetch yet, or done already);
   * else how many posts were made. Throws when the posts could not be made; the next call tries again.
   */
  prepare(): Promise<number | null>;
  /** What the board's and the bot's "swap" and "new image" buttons do */
  actions: IdeaActions;
  /** The digest's: its line on the board and the bot; it has no image and no swap (ADR-032) */
  digestActions: IdeaActions;
  /**
   * With APPROVAL=off (APR-15, ADR-077): why the post still waits for the admin, an image the AI made whole
   * (`IMAGE_MODE=full`), its text and numbers read by no check; null for any other post
   */
  holds(post: Post): string | null;
}

/** Why a post with a full AI image is not approved by the program itself (APR-15, ADR-077) */
export const FULL_IMAGE_HOLD = 'الصورة كلها معمولة بالـ AI (IMAGE_MODE=full): راجع الكلام والأرقام اللي عليها ووافق';

/** The job that makes the day's posts if they are not made yet: after the fetch, and again while a failure lasts */
export const DAY_POSTS_JOB = 'day-posts';
export const DAY_POSTS_PATTERN = '*/15 7-21 * * *';

/** The 09:00 Telegram digest (PUB-01, ADR-032): its kind, its time, and the fewest tenders it is made with */
export const DIGEST_KIND = 'digest';
export const DIGEST_TIME = '09:00';
export const DIGEST_MIN = 3;

/** A post's item for a tender, by its ID: what "never posted before" counts (CNT-01) */
export const TENDER_ITEM = 'tender';
const ITEM = TENDER_ITEM;
type Access = Tender['access'];

/** A post image's design, and its post: null for a new post, whose design is recorded with it (RV63-01) */
interface Look {
  design: Design;
  post: number | null;
}

interface Rendered {
  tender: Tender;
  file: string;
  /** Its story's image (EXT-01, ADR-051) */
  story: string;
  /** The AI's whole image (CNT-16): no design is recorded for it (ADR-061) */
  full: boolean;
}

export function createDayPosts(options: DayPostsOptions): DayPosts {
  const { db, posts, log, dataDir, rules, libraryDir = LIBRARY_DIR, images = NO_GENERATED_IMAGES, renderer = createRenderer, now = () => new Date(), designs = createDesigns(db, 'rotate', now), imageMode = 'scene', captionMode = 'template', captions = NO_AI_CAPTIONS } = options;

  const prepared = db.prepare('SELECT 1 FROM prepared_days WHERE day = ?');
  const markPrepared = db.prepare('INSERT INTO prepared_days (day, prepared_at, post_count) VALUES (?, ?, ?)');
  // Paid tenders in the site's order (ADR-007), only those its last paid fetch returned; free ones CNT-01 ranks.
  const stored = db.prepare(`SELECT record FROM tenders WHERE access = ? AND published_on >= ? AND published_on <= ?
    AND (access = 'free' OR site_rank IS NOT NULL) ORDER BY site_rank, id`);
  const one = db.prepare('SELECT record FROM tenders WHERE id = ?');
  const swappedOut = db.prepare('SELECT tender_id FROM swapped_out');
  const markSwapped = db.prepare('INSERT OR IGNORE INTO swapped_out (tender_id, post_id, swapped_at) VALUES (?, ?, ?)');
  const saveRendered = db.prepare(`INSERT INTO rendered_images (file, tender_id, record, library_image, generated_image, fallback, image_mode, rendered_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
  const renderedAs = db.prepare('SELECT record, library_image, fallback, image_mode FROM rendered_images WHERE file = ?');

  // A tender a swap has given, until it is in its post: two swaps at once never give the same one (RV20-01).
  const given = new Set<number>();

  /**
   * The tenders of one kind a post may be built on that day, best first, as CNT-01 ranks and mixes them; `passed` are
   * left out. `after` are the day's posts already chosen, free or paid, in order: they are not candidates, and their
   * sectors count in the mix, so the two kinds share it (RV21-03). The mix is greedy, so the first candidate is the
   * one the day's list would take next, and leaving out a tender not yet taken keeps the others as they were (RV20-06).
   */
  const candidates = (day: string, access: Access, passed: ReadonlySet<number>, after: readonly Tender[]): Tender[] => {
    const tenders = (stored.all(access, addDays(day, -WINDOW_DAYS), day) as { record: string }[]).map((r) => JSON.parse(r.record) as Tender);
    const taken = new Set([...posts.itemsInPosts(ITEM)].map(Number));
    for (const r of swappedOut.all() as { tender_id: number }[]) taken.add(r.tender_id);
    for (const id of [...given, ...passed, ...after.map((t) => t.id)]) taken.add(id);
    const all = Object.fromEntries(PLATFORMS.map((p) => [p, tenders.length])) as Record<Platform, number>;
    return selectTenders(tenders, { today: day, postedIds: taken, postsPerDay: all, digestSize: 0, skippedTypes: rules.skippedTenderTypes, access, after }).posts.map(
      (p) => p.tender,
    );
  };

  /** The AI's opening of the tender's caption with `ai` (CNT-17, ADR-062); null for the template's */
  const aiOpening = (tender: Tender): string[] | null => {
    if (captionMode !== 'ai') return null;
    const opening = captions.of(tender.id);
    return opening && 'lines' in opening ? opening.lines : null;
  };

  /**
   * Each platform's caption, its link marked with the platform so the site counts where clicks come from (EXT-03), with
   * its line asking to follow the other platforms (CNT-11); its opening the AI's when it wrote one (CNT-17), or `opening`
   */
  const captionsFor = (tender: Tender, platforms: Platform[], opening = aiOpening(tender)): Partial<Record<Platform, string>> =>
    Object.fromEntries(
      platforms.map((p) => {
        const caption = buildCaption({ ...tender, public_url: trackedUrl(tender.public_url, p) }, rules.entityNameMode, followLine(p, rules.follow), opening);
        return [p, captionFor(caption, p)];
      }),
    );

  /**
   * Why a caption of the tender's goes over one of these platforms' limits, for the log, or null when all fit (FIX-01).
   * Its posts all have an image. The template's by default; `opening` checks the AI's (CNT-17).
   */
  const tooLong = (tender: Tender, platforms: readonly Platform[], opening: string[] | null = null): string | null => {
    const captions = captionsFor(tender, [...platforms], opening);
    for (const p of platforms) {
      const over = captionOver(p, captions[p] ?? '', true);
      if (over) return `its ${p} caption ${over.of === 'hashtags' ? 'has' : 'is'} ${over.count} ${over.of}, over the limit of ${over.limit}`;
    }
    return null;
  };

  /**
   * New PNGs of the tender's post and its story with this picture (the story is the post's design laid out tall: EXT-01,
   * ADR-051), in the look's design (CNT-15), or the AI's whole image in its frame (CNT-16), which does without a design
   * (ADR-061) and falls back to it with a library image when it does not load (RV65-02); never overwrites one an older
   * revision shows. Only once both are made are the library image's use, the record it was drawn from, what made it
   * and its design saved (RV20-05).
   */
  const render = async (browser: Renderer, tender: Tender, day: string, picture: Picture, look: Look): Promise<{ file: string; story: string; full: boolean }> => {
    const options = { image: picture.file, design: look.design };
    const full = picture.mode === 'full' ? picture.file! : null;
    let png: Buffer;
    let storyPng: Buffer;
    try {
      png = (await browser.render(full ? fullHtml(full, false) : feedHtml(tender, options))).png;
      storyPng = (await browser.render(full ? fullHtml(full, true) : storyHtml(tender, options), STORY_SIZE)).png;
    } catch (err) {
      if (!full || !(err instanceof RenderError)) throw err;
      log.warn(`Tender ${tender.id}: the AI's whole image could not be shown, so the design with a library image is used: ${err.message}`);
      unshown.delete(tender.id);
      return render(browser, tender, day, fromLibrary(libraryImage(tender), 'failed'), look);
    }
    const dir = path.join(dataDir, 'images', day);
    mkdirSync(dir, { recursive: true });
    let file = path.join(dir, `${tender.id}.png`);
    for (let n = 2; existsSync(file); n++) file = path.join(dir, `${tender.id}-${n}.png`);
    const story = file.replace(/\.png$/, '-story.png');
    writeFileSync(file, png);
    writeFileSync(story, storyPng);
    db.transaction(() => {
      saveRendered.run(file, tender.id, JSON.stringify(tender), picture.library, picture.generated, picture.fallback, picture.mode, now().toISOString());
      if (picture.library !== null) recordImageUse(db, picture.library, tender.id, now());
      if (!full) designs.record(file, look.design, 'tender', false, look.post);
    })();
    return { file, story, full: full !== null };
  };
  const libraryImage = (tender: Tender, shown: string | null = null) => chooseSectorImage(db, readImageLibrary(libraryDir).library, tender.sector, shown);
  /** The template with a library image: by the setting (no fallback), or in place of the AI's image, and why */
  const fromLibrary = (image: string | null, fallback: Fallback | null): Picture => ({ file: image && path.join(libraryDir, image), library: image, generated: null, fallback, mode: 'template' });
  const ownImage = (file: string): Picture => ({ file, library: null, generated: file, fallback: null, mode: imageMode });
  /** The image API is asked: the setting is not `template`, and the API is ready (CNT-16) */
  const asks = () => imageMode !== 'template' && images.ready();
  // A generated image whose post was not saved (the day's posts failed after it was made, or the post image could not
  // be made from it), by tender: the tender's next post image uses it rather than pay for another (RV23-01).
  const unshown = new Map<number, string>();
  /** A generated image no post shows yet: one left from before, else a new one from the image API */
  const generated = async (tender: Tender, day: string): Promise<{ file: string } | { fallback: Fallback }> => {
    const kept = unshown.get(tender.id);
    if (kept !== undefined && existsSync(kept)) return { file: kept };
    const made = await images.make(tender, day, imageMode === 'full' ? 'full' : 'scene');
    if ('file' in made) unshown.set(tender.id, made.file);
    return made;
  };
  /**
   * The tender's own image from the image API (CNT-09), its scene or with `full` its whole post (CNT-16), else a library
   * image and why (ADR-026); with `template`, a library image and the API never asked
   */
  const picture = async (tender: Tender, day: string): Promise<Picture> => {
    if (imageMode === 'template') return fromLibrary(libraryImage(tender), null);
    const made = await generated(tender, day);
    return 'file' in made ? ownImage(made.file) : fromLibrary(libraryImage(tender), made.fallback);
  };

  /**
   * The next tender of the day's free or paid list whose post renders whole; one whose text cannot be shown is passed over
   * (CNT-03) and the list made again without it, so the sectors stay mixed (RV20-06); so is one with a caption over one
   * of the post's platforms' limits (FIX-01), and a paid tender that came with a field only subscribers see (CNT-07),
   * though the contract check already refuses such an answer
   */
  const nextRendered = async (
    browser: Renderer,
    day: string,
    access: Access,
    platforms: readonly Platform[],
    passed: Set<number>,
    look: Look,
    after: readonly Tender[] = [],
  ): Promise<Rendered | null> => {
    for (;;) {
      const tender = candidates(day, access, passed, after)[0];
      if (!tender) return null;
      try {
        // The captions are checked first: no image is asked for or drawn for a post that cannot be offered.
        const long = tooLong(tender, platforms);
        if (long !== null) {
          log.warn(`Tender ${tender.id} was passed over: ${long}`);
          passed.add(tender.id);
          continue;
        }
        // No image is asked of the API for a post that cannot show its text (ADR-026): its fit, and its story's, is tried
        // first. A whole AI image needs it too: the template is its fallback.
        if (asks()) {
          await browser.render(feedHtml(tender, { image: null, design: look.design }));
          await browser.render(storyHtml(tender, { image: null, design: look.design }), STORY_SIZE);
        }
        const rendered = await render(browser, tender, day, await picture(tender, day), look);
        return { tender, ...rendered };
      } catch (err) {
        if (err instanceof RenderError) log.warn(`Tender ${tender.id} was passed over: ${err.message}`);
        else if (err instanceof HiddenFieldsError) log.error(err.message);
        else throw err;
        passed.add(tender.id);
      }
    }
  };

  /**
   * Each post's AI caption opening, with `ai` (CNT-17): asked once the post is sure to be offered; over a limit, the
   * template's stands. Just before each ask (an ask may take a minute: RV67-02), `platforms` gives, from the switches
   * then, the platforms whose captions must fit; none left: no ask (RV66-11).
   */
  const askCaptions = async (wanted: { tender: Tender; platforms: (on: ReturnType<Posts['platformSwitches']>) => readonly Platform[] }[]) => {
    if (captionMode !== 'ai') return;
    for (const { tender, platforms } of wanted) {
      const still = platforms(posts.platformSwitches());
      if (still.length > 0) await captions.write(tender, (lines) => tooLong(tender, still, lines));
    }
  };

  /** A slot can be given while its approval is open, on a minute the Cairo clock shows (not one it skips) */
  const open = (at: string) => {
    const moment = new Date(at);
    return localTime(moment) === at && moment.getTime() - APPROVAL_CLOSES_BEFORE_MINUTES * 60_000 > now().getTime();
  };

  /**
   * The 09:00 Telegram digest (PUB-01, ADR-032): the day's best free tenders, the single posts' first in their order,
   * topped up with the next best by CNT-01's rules; made with the day's posts while its approval is open, and only with
   * at least DIGEST_MIN tenders. Its tenders count as posted, like every post's (CNT-01).
   */
  const digestFor = (day: string, posted: readonly Tender[]): ReadyPost | null => {
    const size = rules.digestSize ?? 0;
    const at = `${day}T${DIGEST_TIME}`;
    if (size === 0 || !open(at)) return null;
    const own = posted.filter((t) => t.access === 'free').slice(0, size);
    const more = own.length < size ? candidates(day, 'free', new Set(), posted).slice(0, size - own.length) : [];
    // The digest is a Telegram text message: tenders are left off its end until it fits (FIX-01).
    let tenders = [...own, ...more];
    const all = tenders.length;
    const digestCaption = (list: readonly Tender[]) => buildDigestCaption(list, followLine('telegram', rules.follow));
    while (tenders.length >= DIGEST_MIN && captionOver('telegram', digestCaption(tenders), false)) tenders = tenders.slice(0, -1);
    const left = all - tenders.length;
    const limit = CAPTION_LIMITS.telegram.withoutImage;
    if (left > 0 && tenders.length < DIGEST_MIN) log.warn(`No ${DIGEST_TIME} digest: ${DIGEST_MIN} tenders' caption is over Telegram's limit of ${limit}`);
    else if (left > 0) log.warn(`The ${DIGEST_TIME} digest left out ${left} tender${left === 1 ? '' : 's'}: its caption was over Telegram's limit of ${limit}`);
    if (tenders.length < DIGEST_MIN) return null;
    return {
      kind: DIGEST_KIND,
      endsAt: null,
      captions: { telegram: digestCaption(tenders) },
      image: '',
      items: tenders.map((t) => ({ kind: ITEM, id: String(t.id) })),
      targets: [{ platform: 'telegram', at }],
    };
  };

  /** Whether a platform the day posts on (its posts, or Telegram's digest) is switched on (APR-07) */
  const anyOn = (switches: Record<Platform, { on: boolean }>) =>
    PLATFORMS.some((p) => switches[p].on && (rules.postsPerDay[p] > 0 || (p === 'telegram' && (rules.digestSize ?? 0) > 0)));
  let offDay = '';
  /** The day waits while every platform is switched off; said once a day, not at every run (ADR-047) */
  const allOff = (day: string): null => {
    if (offDay !== day) {
      offDay = day;
      log.info("Today's posts wait: every platform is switched off on the board; they are made once one is on, for the times still open");
    }
    return null;
  };

  async function prepareDay(): Promise<number | null> {
    const day = inCairo(now()).day;
    if (!fetchDone(db, day, rules.paidEvery > 0) || prepared.get(day)) return null;
    // On a restored copy the day waits for the restore page: a tender posted after the copy is not known until it is
    // recorded there. The job's next run after "done" makes the day (RV26-01).
    if (posts.killSwitch().restored !== null) return null;

    // Post i goes to each platform that has an i-th post a day, at that platform's i-th time; a slot whose approval
    // has already closed is dropped, and a post with none left is not made: the best tenders take the slots still open.
    // Every n-th post is a paid tender's teaser, counted before any is dropped, so it keeps its time (ADR-024).
    // A platform switched off on the board is left out of the day's posts and the digest (APR-07, ADR-046).
    // With every platform of the day switched off the day is not made, nor marked done: the job's next run after one is
    // turned on makes it, with the times still open (ADR-047).
    const switches = posts.platformSwitches();
    if (!anyOn(switches)) return allOff(day);
    const perDay = (p: Platform) => (switches[p].on ? rules.postsPerDay[p] : 0);
    const count = Math.max(0, ...PLATFORMS.map(perDay));
    const slots = Array.from({ length: count }, (_, i) => ({
      index: i,
      access: (rules.paidEvery > 0 && (i + 1) % rules.paidEvery === 0 ? 'paid' : 'free') as Access,
      targets: PLATFORMS.filter((p) => i < perDay(p))
        .map((platform) => ({ platform, at: `${day}T${rules.postTimes[platform][i]}` }))
        .filter((t) => open(t.at)),
    })).filter((slot) => slot.targets.length > 0);

    const made: (Rendered & { targets: ReadyPost['targets']; design: Design })[] = [];
    if (slots.length > 0) {
      const passed = new Set<number>();
      // A post with no tender of its kind left takes one of the other kind (ADR-024); none are paid with teasers off.
      const kinds = (access: Access): Access[] => (rules.paidEvery === 0 ? ['free'] : access === 'paid' ? ['paid', 'free'] : ['free', 'paid']);
      const browser = await renderer();
      try {
        for (const { index, access, targets } of slots) {
          let next: Rendered | null = null;
          // Each post takes its place's design of the day (CNT-15, ADR-060, RV63-03), kept by a slot whose time passed.
          const look = { design: designs.ofSlot(day, index), post: null };
          for (const kind of kinds(access)) {
            next = await nextRendered(browser, day, kind, targets.map((t) => t.platform), passed, look, made.map((m) => m.tender));
            if (next) break;
          }
          if (!next) break;
          made.push({ ...next, targets, design: look.design });
        }
      } finally {
        await browser.close();
      }
    }

    // The AI's caption is asked only for a post still to be offered, on the times still open and the platforms still on
    // when it is asked (CNT-17, RV66-11, RV67-02); over a limit, the template's stands.
    await askCaptions(made.map((m) => ({ tender: m.tender, platforms: (on) => m.targets.filter((t) => open(t.at) && on[t.platform].on).map((t) => t.platform) })));
    // A time whose approval closed while the images were made is dropped now, not refused with the whole day (RV20-02);
    // so is a platform switched off meanwhile (RV48-02).
    const timely = made.map((m) => ({ ...m, targets: m.targets.filter((t) => open(t.at)) })).filter((m) => m.targets.length > 0);
    const still = posts.platformSwitches();
    if (!anyOn(still)) return allOff(day);
    const kept = timely.map((m) => ({ ...m, targets: m.targets.filter((t) => still[t.platform].on) })).filter((m) => m.targets.length > 0);
    const off = PLATFORMS.filter((p) => !(switches[p].on && still[p].on) && rules.postsPerDay[p] > 0);
    const ready: ReadyPost[] = kept.map((m) => ({
        kind: m.tender.access,
        endsAt: null,
        captions: captionsFor(m.tender, m.targets.map((t) => t.platform)),
        image: m.file,
        storyImage: m.story,
        altText: buildAltText(m.tender, rules.entityNameMode),
        items: [{ kind: ITEM, id: String(m.tender.id) }],
        targets: m.targets,
      }));

    const telegramOn = switches.telegram.on && still.telegram.on;
    const digest = telegramOn ? digestFor(day, kept.map((m) => m.tender)) : null;

    // All of the day's posts, their designs and the mark that it is done, or none of them (RV63-01).
    db.transaction(() => {
      // A whole AI image takes no design: its post is a look of its own (ADR-061).
      ready.forEach((post, i) => {
        const id = posts.create(post, 'idea');
        if (!kept[i]!.full) designs.record(post.image, kept[i]!.design, 'tender', true, id);
      });
      if (digest) posts.create(digest, 'idea');
      markPrepared.run(day, now().toISOString(), ready.length + (digest ? 1 : 0));
    })();
    for (const post of ready) unshown.delete(Number(post.items[0]!.id));
    const fewer = made.length < slots.length ? ` of ${slots.length} (not enough tenders)` : '';
    const late = made.length - timely.length;
    const dropped = count - slots.length + late;
    const paid = ready.filter((p) => p.kind === 'paid').length;
    const digestLine = (rules.digestSize ?? 0) === 0 ? '' : !telegramOn ? `; no ${DIGEST_TIME} digest (Telegram is switched off)` : digest ? `; the ${DIGEST_TIME} digest with ${digest.items.length} tenders` : `; no ${DIGEST_TIME} digest (its approval has closed, or fewer than ${DIGEST_MIN} tenders)`;
    const offLine = off.length > 0 ? `; switched off on the board, so left out: ${off.join(', ')}` : '';
    log.info(`Today's posts made: ${ready.length}${paid > 0 ? ` (${paid} paid)` : ''}${fewer}${dropped > 0 ? `; ${dropped} whose times had passed were dropped` : ''}${digestLine}${offLine}`);
    return ready.length + (digest ? 1 : 0);
  }

  // Prepare, swap and new image one at a time, so none picks a tender another is picking (RV20-01).
  let queue: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const run = queue.then(work, work);
    queue = run.catch(() => {});
    return run;
  };
  let preparing: Promise<number | null> | null = null;

  const tenderId = (post: Post) => {
    const item = post.items.find((i) => i.kind === ITEM);
    return item ? Number(item.id) : null;
  };
  /** The tender as the post's image was drawn, else as stored */
  const tenderOf = (post: Post): Tender | null => {
    const drawn = renderedAs.get(post.image) as { record: string } | undefined;
    const id = tenderId(post);
    const row = drawn ?? (id === null ? undefined : (one.get(id) as { record: string } | undefined));
    return row ? (JSON.parse(row.record) as Tender) : null;
  };
  const dayOf = (post: Post) => post.targets[0]?.at.slice(0, 10) ?? inCairo(now()).day;
  /** A swap or a new image keeps the post's design, after the admin's own image too (RV63-02); a post made before CNT-15 takes the next one */
  const lookOf = (post: Post): Look => ({ design: designs.ofPost(post) ?? designs.next('tender'), post: post.id });
  /**
   * The board's and the bot's note on what made the post's image (CNT-16): the template in place of the AI's image and
   * why (ADR-026), else its mode; null for an image made before CNT-16 from the AI
   */
  const imageNote = (post: Post): { text: string; strong?: boolean } | null => {
    const row = renderedAs.get(post.image) as { fallback: Fallback | null; image_mode: ImageMode | null } | undefined;
    if (row?.fallback) return { text: `🖼️ ${FALLBACK_NOTES[row.fallback]}` };
    if (!row?.image_mode) return null;
    return row.image_mode === 'full' ? { text: MODE_NOTES.full, strong: true } : { text: MODE_NOTES[row.image_mode] };
  };
  /**
   * The board's and the bot's note on what wrote the post's caption (CNT-17, ADR-062): the AI, to be read before approving,
   * while a caption still opens with the lines it wrote, whatever the mode now (RV66-12); else, with `ai`, the template
   * in place of the AI and why, a refused one's check too (RV66-13). Null when the AI was never asked for it.
   */
  const captionNote = (post: Post): { text: string; strong?: boolean } | null => {
    const id = tenderId(post);
    if (id === null) return null;
    const lines = captions.written(id);
    if (lines && Object.values(post.captions).some((c) => c?.startsWith(lines.join('\n')))) return { text: AI_CAPTION_NOTE, strong: true };
    // Why the template wrote it is said only while the AI is the mode: after a switch to the template it is no news.
    const opening = captions.of(id);
    if (captionMode !== 'ai' || opening === null || 'lines' in opening) return null;
    const check = opening.check ? ` (${OPENING_CHECK_NOTES[opening.check]})` : '';
    return { text: `✍️ ${CAPTION_FALLBACK_NOTES[opening.fallback]}${check}` };
  };
  /** The board's and the bot's name of the post's design; null for a post made before CNT-15 */
  const designName = (post: Post): string | null => {
    const design = designs.of(post.image);
    return design && DESIGN_NAMES[design];
  };

  return {
    holds: (post) => ((renderedAs.get(post.image) as { image_mode: ImageMode | null } | undefined)?.image_mode === 'full' ? FULL_IMAGE_HOLD : null),
    prepare() {
      // The start, the fetch and the retry job may ask at once: one run, the others get its answer.
      preparing ??= inTurn(prepareDay).finally(() => {
        preparing = null;
      });
      return preparing;
    },
    digestActions: {
      describe: (post) => `📋 مناقصات النهارده الساعة ${DIGEST_TIME} · ${post.items.length} مناقصات: ${post.items.map((i) => i.id).join('، ')}`,
    },
    actions: {
      describe(post) {
        const tender = tenderOf(post);
        // A teaser is marked as one on the board and in the bot (CNT-07).
        const paid = post.kind === 'paid' ? '🔒 مدفوعة · ' : '';
        const design = designName(post);
        const line = `${tender ? `${paid}مناقصة ${tender.id} · ${tender.sector ?? 'من غير قطاع'}: ${tender.title}` : `${paid}بوست ${post.id}`}${design ? ` · 🎨 ${design}` : ''}`;
        // What made the image (CNT-16), and a library image in place of a generated one with why (ADR-026).
        const notes = [imageNote(post), captionNote(post)].flatMap((note) => (note ? [note.text] : []));
        return [line, ...notes].join(' · ');
      },
      // The same, apart for the board (FIX-07): free or paid, the number, the sector and the city over the title.
      headline(post) {
        const tender = tenderOf(post);
        if (!tender) return null;
        const note = imageNote(post);
        const tags = [
          post.kind === 'paid' ? { text: '🔒 مدفوعة', strong: true } : { text: 'مجانية' },
          { text: `مناقصة ${tender.id}` },
          ...[tender.sector, tender.city].filter((t): t is string => Boolean(t)).map((text) => ({ text })),
          ...[designName(post)].filter((t): t is string => Boolean(t)).map((name) => ({ text: `🎨 ${name}` })),
          ...(note ? [note] : []),
          ...[captionNote(post)].filter((n): n is { text: string; strong?: boolean } => n !== null),
        ];
        return { title: tender.title, tags };
      },
      // A new image from the image API (CNT-09), else another image of the tender's sector than the one shown; drawn
      // from the record the post's captions came from (RV20-03). None when neither can be had.
      regenerate: (post) =>
        inTurn(async (): Promise<NewContent | null> => {
          const drawn = renderedAs.get(post.image) as { record: string; library_image: string | null } | undefined;
          if (!drawn) return null;
          const tender = JSON.parse(drawn.record) as Tender;
          const day = dayOf(post);
          // A new image is paid for only once the browser is open, so none is lost when it cannot be (RV23-02); one
          // made and left unshown is used by the next ask (RV23-01). With no API to ask, the picture costs nothing and
          // is chosen first: with no other library image, no browser is opened. With `template` the API is never asked.
          const choose = async (): Promise<Picture | null> => {
            const made = imageMode === 'template' ? { fallback: null } : await generated(tender, day);
            if ('file' in made) return ownImage(made.file);
            const image = libraryImage(tender, drawn.library_image);
            return image === null || image === drawn.library_image ? null : fromLibrary(image, made.fallback);
          };
          const free = !asks() && !unshown.has(tender.id);
          const chosen = free ? await choose() : undefined;
          if (chosen === null) return null;
          const browser = await renderer();
          try {
            const next = chosen ?? (await choose());
            if (next === null) return null;
            const { file: image, story } = await render(browser, tender, day, next, lookOf(post));
            unshown.delete(tender.id);
            return { image, storyImage: story };
          } finally {
            await browser.close();
          }
        }),
      // The best tender left for the post's day, of the post's kind (ADR-024), with its captions for the post's
      // platforms and its image.
      swap: (post) =>
        inTurn(async (): Promise<NewContent | null> => {
          for (const id of [...given]) if (posts.itemsInPosts(ITEM).has(String(id))) given.delete(id);
          const old = tenderId(post);
          const day = dayOf(post);
          const browser = await renderer();
          let next: Rendered | null;
          // Only the platforms the new content goes to now are checked: one taken off is not (RV40-02).
          const open = [...new Set(post.targets.filter((t) => t.state === 'prepared' || t.state === 'approved').map((t) => t.platform))];
          try {
            next = await nextRendered(browser, day, post.kind === 'paid' ? 'paid' : 'free', open, new Set(old === null ? [] : [old]), lookOf(post));
          } finally {
            await browser.close();
          }
          if (!next) return null;
          // A switched-off platform's target stays in the post, and its caption is checked when the post is saved: every
          // open platform's must fit (RV67-01). None on: no ask.
          await askCaptions([{ tender: next.tender, platforms: (on) => (open.some((p) => on[p].on) ? open : []) }]);
          given.add(next.tender.id);
          unshown.delete(next.tender.id);
          if (old !== null) markSwapped.run(old, post.id, now().toISOString());
          return {
            captions: captionsFor(next.tender, [...new Set(post.targets.map((t) => t.platform))]),
            image: next.file,
            storyImage: next.story,
            altText: buildAltText(next.tender, rules.entityNameMode),
            items: [{ kind: ITEM, id: String(next.tender.id) }],
          };
        }),
    },
  };
}

/** The process clock's "YYYY-MM-DDTHH:MM" for a moment (Cairo in the program) */
function localTime(d: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`;
}
