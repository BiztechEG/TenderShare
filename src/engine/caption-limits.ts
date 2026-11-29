import { PLATFORM_NAMES, type Platform } from './platforms.ts';

export interface CaptionLimit {
  /** Characters in a caption, as JavaScript counts a string's length: an emoji counts as two, never fewer than the platform counts */
  characters: number;
  /** Characters in a post with no image, where the platform's limit differs */
  withoutImage?: number;
  hashtags?: number;
}

/**
 * Each platform's caption limits, in one place (FIX-01, ADR-044): its publisher refuses a caption over them at publish
 * time, and the posts refuse one before it is offered for approval.
 * - Telegram (Bot API): 1024 for a photo's caption, 4096 for a text message (the digest)
 * - Facebook: 63,206, the figure the guides give; Meta's docs publish none
 * - Instagram (Graph API): 2200 characters and 30 hashtags
 * - LinkedIn (its help on posting): 3000
 * - WhatsApp: 1024 for a photo's caption
 */
export const CAPTION_LIMITS: Record<Platform, CaptionLimit> = {
  telegram: { characters: 1024, withoutImage: 4096 },
  facebook: { characters: 63_206 },
  instagram: { characters: 2200, hashtags: 30 },
  linkedin: { characters: 3000 },
  whatsapp: { characters: 1024 },
};

export interface CaptionOver {
  of: 'characters' | 'hashtags';
  count: number;
  limit: number;
  /** The post has an image */
  image: boolean;
}

/** How the caption goes over the platform's limit, or null when it fits; `image` says whether the post has one */
export function captionOver(platform: Platform, caption: string, image: boolean): CaptionOver | null {
  const limits = CAPTION_LIMITS[platform];
  const limit = image ? limits.characters : (limits.withoutImage ?? limits.characters);
  if (caption.length > limit) return { of: 'characters', count: caption.length, limit, image };
  const hashtags = caption.match(/#[^\s#]+/g)?.length ?? 0;
  if (limits.hashtags !== undefined && hashtags > limits.hashtags) return { of: 'hashtags', count: hashtags, limit: limits.hashtags, image };
  return null;
}

/** The admin's note for a caption over the platform's limit, with its length and the limit */
export function captionOverNote(platform: Platform, over: CaptionOver): string {
  const name = PLATFORM_NAMES[platform];
  if (over.of === 'hashtags') return `الكابشن فيه ${over.count} هاشتاج، و${name} بياخد ${over.limit} بس`;
  if (!over.image) return `الرسالة ${over.count} حرف، و${name} بياخد ${over.limit} بس: قصّرها`;
  const photo = CAPTION_LIMITS[platform].withoutImage === undefined ? '' : ' مع الصورة';
  return `الكابشن ${over.count} حرف، و${name} بياخد ${over.limit} بس${photo}: قصّره`;
}

/** The admin's note when the caption goes over the platform's limit, or null when it fits */
export function captionProblem(platform: Platform, caption: string, image: boolean): string | null {
  const over = captionOver(platform, caption, image);
  return over && captionOverNote(platform, over);
}
