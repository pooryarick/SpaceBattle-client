import test from 'node:test';
import assert from 'node:assert/strict';
import { RadarCamera, closestItem, displayedPosition, normalizeFrame } from '../SpaceBattle.Http/wwwroot/play/radar-model.mjs';

test('zoom keeps the cursor over the same world coordinates', () => {
    const camera = new RadarCamera();
    const before = camera.world(130, 93, 800, 420);
    camera.zoom(1.5, 130, 93, 800, 420);
    const after = camera.world(130, 93, 800, 420);
    assert.ok(before.every((value, axis) => Math.abs(value - after[axis]) < 1e-9));
});

test('snapshots retain valid items and interpolation follows server positions', () => {
    const frame = normalizeFrame({ items: [{ id: 'one', kind: 'Ship', position: [6, 4, 0] },
        { id: 'one', kind: 'Ship', position: [99, 99] }, { id: 'bad', kind: 'Meteor', position: [NaN, 4] }] });
    assert.equal(frame.items.length, 2);
    assert.equal(frame.items[1].position, null);
    assert.deepEqual(displayedPosition(frame.items[0], { position: [2, 2] }, .5), [4, 3]);
    assert.equal(closestItem(frame.items, [6, 5], (x, y) => [x, y]).id, 'one');
});
