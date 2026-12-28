import test from 'node:test';
import assert from 'node:assert/strict';
import { battleOutcome } from '../SpaceBattle.Http/wwwroot/play/observation.mjs';

test('outcome is shown after the server decides the result', () => {
    assert.equal(battleOutcome({ progress: { isFinished: false } }, 'p1'), null);
    assert.equal(battleOutcome({ progress: { isFinished: true, winner: 'p1' } }, 'p1'), 'Победа');
    assert.equal(battleOutcome({ progress: { isFinished: true, winner: 'p2' } }, 'p1'), 'Победитель · p2');
    assert.equal(battleOutcome({ progress: { isFinished: true, winner: null } }, 'p1'), 'Ничья');
});
