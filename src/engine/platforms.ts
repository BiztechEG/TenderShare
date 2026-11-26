/** The platforms the engine publishes to, in the order they are built (docs/plan.md, phase 4). */
export const PLATFORMS = ['telegram', 'facebook', 'instagram', 'linkedin', 'whatsapp'] as const;

export type Platform = (typeof PLATFORMS)[number];
