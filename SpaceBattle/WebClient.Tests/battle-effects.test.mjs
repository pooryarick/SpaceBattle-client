import test from 'node:test';
import assert from 'node:assert/strict';
import { BattleEffects } from '../SpaceBattle.Http/wwwroot/play/battle-effects.mjs';

test('a confirmed live shot is visible without a projectile in the snapshots', () => {
    const effects = new BattleEffects();
    const view = { mode: 'live', game: 'duel', player: 'p1', frame: { items: [] } };
    const order = { action: 'Shooting', game: 'duel', player: 'p1', origin: { position: [1, 2], direction: 3 } };
    effects.confirmedShot({ ...order, status: 'Rejected' }, view, 0);
    effects.confirmedShot({ ...order, status: 'Executed', game: 'other' }, view, 0);
    effects.confirmedShot({ ...order, status: 'Executed', player: 'p2' }, view, 0);
    assert.deepEqual(effects.active(10), []);

    effects.confirmedShot({ ...order, status: 'Executed' }, view, 100);
    const [shot] = effects.active(500);
    assert.equal(shot.kind, 'shot');
    assert.deepEqual(shot.position, [1, 2]);
    assert.equal(shot.direction, 3);
    assert.deepEqual(effects.active(751), []);
});

test('a disappearing projectile leaves a brief trace and a newly destroyed ship gets an impact marker', () => {
    const effects = new BattleEffects();
    const ship = { id: 'target', kind: 'Ship', position: [8, 2], destroyed: false };
    const projectile = { id: 'shot', kind: 'Projectile', position: [7, 2], direction: 0 };
    effects.observe([ship, projectile], [{ ...ship, destroyed: true }], 100);
    assert.deepEqual(effects.active(101).map(effect => [effect.kind, effect.position]), [
        ['trace', [7, 2]], ['impact', [8, 2]]
    ]);
    effects.observe([{ ...ship, destroyed: true }], [{ ...ship, destroyed: true }], 102);
    assert.equal(effects.active(103).length, 2);
    effects.reset();
    assert.deepEqual(effects.active(104), []);
});
