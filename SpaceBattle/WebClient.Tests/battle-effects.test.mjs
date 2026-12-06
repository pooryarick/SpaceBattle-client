import test from 'node:test';
import assert from 'node:assert/strict';
import { BattleEffects } from '../SpaceBattle.Http/wwwroot/play/battle-effects.mjs';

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

test('a projectile recorded only between live samples leaves one trace', () => {
    const effects = new BattleEffects();
    const shot = { id: 'shot', kind: 'Projectile', position: [1, 0] };
    effects.observe([], [], 100, [shot, { ...shot, position: [2, 0] }]);
    assert.deepEqual(effects.active(100).map(effect => effect.position), [[2, 0]]);
});
