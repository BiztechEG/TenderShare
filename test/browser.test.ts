import type { Locator } from 'playwright';
import { describe, expect, it } from 'vitest';
import { publishClick } from '../src/engine/publish/browser.ts';
import { KillSwitchOn, MayHavePublished, NothingPublished } from '../src/engine/publish/publisher.ts';

/** A button that records what was done to it; `free` says whether it is the top element where it would be clicked */
function button(free: boolean, clickFails = false) {
  const done: string[] = [];
  const page = {
    mouse: {
      click: async () => {
        done.push('mouse click');
        if (clickFails) throw new Error('Target page, context or browser has been closed');
      },
    },
  };
  const locator = {
    click: async (options?: { trial?: boolean }) => void done.push(options?.trial ? 'trial' : 'click'),
    boundingBox: async () => ({ x: 10, y: 20, width: 40, height: 20 }),
    evaluate: async () => free,
    page: () => page,
  } as unknown as Locator;
  return { locator, done };
}

const options = { what: 'Send', site: 'واتساب', timeout: 1_000, shot: async () => undefined };

describe('PUB-05 the click that publishes (RV39-01)', () => {
  it('clicks at once after the kill switch said go, with nothing that could wait for the button', async () => {
    const { locator, done } = button(true);
    await publishClick(locator, () => (done.push('kill switch'), true), options);
    expect(done).toEqual(['trial', 'kill switch', 'mouse click']);
  });

  it('clicks nothing when the button is covered or disabled once the kill switch said go', async () => {
    const { locator, done } = button(false);
    const err = await publishClick(locator, () => (done.push('kill switch'), true), options).catch((e: Error) => e);
    expect(err).toBeInstanceOf(NothingPublished);
    expect(done).toEqual(['trial', 'kill switch']);
  });

  it('clicks nothing when the kill switch is on', async () => {
    const { locator, done } = button(true);
    const err = await publishClick(locator, () => false, options).catch((e: Error) => e);
    expect(err).toBeInstanceOf(KillSwitchOn);
    expect(done).toEqual(['trial']);
  });

  it('says it may have published when the mouse click itself fails: it may have landed (RV38-03)', async () => {
    const { locator, done } = button(true, true);
    const err = await publishClick(locator, () => true, options).catch((e: Error) => e);
    expect(err).toBeInstanceOf(MayHavePublished);
    expect(done).toEqual(['trial', 'mouse click']);
  });
});
