/** The platforms the engine publishes to, in the order they are built (docs/plan.md, phase 4). */
export const PLATFORMS = ['telegram', 'facebook', 'instagram', 'linkedin', 'whatsapp'] as const;

export type Platform = (typeof PLATFORMS)[number];

/** Each platform's name as the admin reads it */
export const PLATFORM_NAMES: Record<Platform, string> = {
  telegram: 'تليجرام',
  facebook: 'فيسبوك',
  instagram: 'إنستجرام',
  linkedin: 'لينكدإن',
  whatsapp: 'واتساب',
};

/** The platforms whose official API takes a story (EXT-01, ADR-051): a post there gets a story target too */
export const STORY_PLATFORMS: readonly Platform[] = ['facebook', 'instagram'];

/** What a target publishes on its platform (ADR-051): the post itself, or its story */
export const FORMATS = ['feed', 'story'] as const;
export type Format = (typeof FORMATS)[number];

/** A target's name as the admin reads it: the platform's, or "ستوري" and the platform's for a story */
export function targetName(target: { platform: Platform; format: Format }): string {
  return target.format === 'story' ? `ستوري ${PLATFORM_NAMES[target.platform]}` : PLATFORM_NAMES[target.platform];
}

/** The targets' names in a sentence, each once, the stories' after the posts' (EXT-01): "تليجرام وفيسبوك وستوري فيسبوك" */
export function targetNames(targets: readonly { platform: Platform; format: Format }[]): string {
  const of = (format: Format) => [...new Set(targets.filter((t) => t.format === format).map((t) => PLATFORM_NAMES[t.platform]))].join(' و');
  const stories = of('story');
  return [of('feed'), stories && `ستوري ${stories}`].filter(Boolean).join(' و');
}
