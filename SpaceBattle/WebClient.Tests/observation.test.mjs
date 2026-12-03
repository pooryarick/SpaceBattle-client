import test from 'node:test';
import assert from 'node:assert/strict';
import { battleOutcome, observationDelay } from '../SpaceBattle.Http/wwwroot/play/observation.mjs';

test('observation respects server retry delays and limits backoff', () => {
    assert.equal(observationDelay({ failures: 0 }), 420);
    assert.equal(observationDelay({ failures: 0, inactive: true }), 2200);
    assert.equal(observationDelay({ failures: 0, missing: true }), 1350);
    assert.equal(observationDelay({ failures: 1, retryAfter: 2 }), 2000);
    assert.equal(observationDelay({ failures: 12 }), 10000);
});

test('outcome is shown after the server decides the result', () => {
    assert.equal(battleOutcome({ progress: { isFinished: false } }, 'p1'), null);
    assert.equal(battleOutcome({ progress: { isFinished: true, winner: 'p1' } }, 'p1'), 'Победа');
    assert.equal(battleOutcome({ progress: { isFinished: true, winner: 'p2' } }, 'p1'), 'Победитель · p2');
    assert.equal(battleOutcome({ progress: { isFinished: true, winner: null } }, 'p1'), 'Ничья');
});
