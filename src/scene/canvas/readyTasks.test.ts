import { DefaultLoadingManager } from 'three';
import { describe, expect, it } from 'vitest';
import { useSceneStore, whenSceneReady } from '../../app/sceneStore';
import { trackLoadActivity } from './readyTasks';

describe('scene readiness', () => {
  it('counts every loader item, failures included', () => {
    const activity = trackLoadActivity();
    const base = { ...activity };
    DefaultLoadingManager.itemStart('a.glb');
    DefaultLoadingManager.itemStart('b.png');
    expect(activity.pending).toBe(base.pending + 2);
    DefaultLoadingManager.itemEnd('a.glb');
    // three's loaders report a failure as itemError followed by itemEnd
    DefaultLoadingManager.itemError('b.png');
    DefaultLoadingManager.itemEnd('b.png');
    expect(activity.pending).toBe(base.pending);
    expect(activity.started - base.started).toBe(2);
    expect(activity.finished - base.finished).toBe(2);
    expect(trackLoadActivity()).toBe(activity);
  });

  it('whenSceneReady resolves for its owner only', async () => {
    useSceneStore.setState({ readyOwner: null });
    let ready = false;
    const wait = whenSceneReady('match.game').then(() => {
      ready = true;
    });
    useSceneStore.setState({ readyOwner: 'backdrop' });
    await Promise.resolve();
    expect(ready).toBe(false);
    useSceneStore.setState({ readyOwner: 'match.game' });
    await wait;
    expect(ready).toBe(true);
    await expect(whenSceneReady('match.game')).resolves.toBeUndefined();
  });
});
