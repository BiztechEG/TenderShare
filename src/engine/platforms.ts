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
