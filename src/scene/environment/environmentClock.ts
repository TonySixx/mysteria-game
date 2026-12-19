/** Shared clock of the environment's own animated bits (spire glows). Advanced by BattlefieldEnvironment. */
export interface EnvironmentClock {
  readonly time: { value: number };
  advance(dt: number): void;
}

export function createEnvironmentClock(): EnvironmentClock {
  const time = { value: 0 };
  return {
    time,
    advance(dt) {
      time.value += dt;
    },
  };
}
