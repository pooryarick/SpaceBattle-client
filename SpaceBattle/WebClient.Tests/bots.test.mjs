import test from 'node:test';
import assert from 'node:assert/strict';
import { botResult, sourceBytes, starterPrograms } from '../SpaceBattle.Http/wwwroot/play/bot-model.mjs';
import { spawnSync } from 'node:child_process';

test('the JS starter emits a single server-compatible order or skips the turn', () => {
    for (const [ships, expected] of [
        [[{ id: 's1', kind: 'Ship', ammo: 2 }], { id: 's1', action: 'Shooting' }],
        [[], null]
    ]) {
        const run = spawnSync(process.execPath, ['-e', starterPrograms.javascript], { input: JSON.stringify({ ships }), encoding: 'utf8' });
        assert.equal(run.status, 0, run.stderr);
        assert.deepEqual(JSON.parse(run.stdout), expected);
    }
});

test('run outcomes separate skipped turns from accepted tracked orders', () => {
    assert.equal(botResult({ status: 204 }).order, undefined);
    assert.deepEqual(botResult({ status: 202, data: { orderId: 'test' } }).order, 'test');
    assert.equal(sourceBytes('Флот'), 8);
});
