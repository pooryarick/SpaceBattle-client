import test from 'node:test';
import assert from 'node:assert/strict';
import { invitation, fleetSummary, targetLabel } from '../SpaceBattle.Http/wwwroot/play/pilot-model.mjs';
import { battleOutcome } from '../SpaceBattle.Http/wwwroot/play/observation.mjs';

test('invitation contains only the game id and no previous query parameters', () => {
    assert.equal(invitation('https://local.test/play/?ignored=1#battle', 'test room'), 'https://local.test/play/?game=test+room#login');
});

test('HUD counts only surviving ships and shows the server heading', () => {
    const fighter = { id: 'v', owner: 'p1', kind: 'Ship', position: [4, 2], direction: 2 };
    assert.deepEqual(fleetSummary([fighter, { ...fighter, owner: 'p2', destroyed: true }, { kind: 'Projectile' }], 'p1'),
        { own: 1, rival: 0 });
    assert.equal(targetLabel(fighter), 'v · (4, 2) · 90°');
    assert.equal(battleOutcome({ progress: { isFinished: true, failed: true } }, 'p1'), 'Бой прерван сервером');
});
