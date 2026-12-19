/**
 * Test helpers for the WP-MENUS-B screens: the gallery's in-memory services behind the real
 * cache (`setServices(fake, { cached: true })`), so screens run their real data hooks.
 */
import { setServices } from '../../../data';
import { createFakeServices, type FakeOptions, type FakeServices } from '../../../dev/menus-b/fakeServices';
import { makeWorld, type ScenarioInput } from '../../../dev/menus-b/scenarios';

export function installFakes(input: ScenarioInput = {}, options: FakeOptions = {}): FakeServices {
  const fake = createFakeServices(makeWorld(input), options);
  setServices(fake, { cached: true });
  return fake;
}

export function resetFakes(): void {
  setServices(null);
}

export { SCENARIOS } from '../../../dev/menus-b/scenarios';
export { setFailure } from '../../../dev/menus-b/fakeServices';
