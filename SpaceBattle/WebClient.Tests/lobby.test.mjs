import test from 'node:test';
import assert from 'node:assert/strict';
import { startingRules, proposalFleets } from '../SpaceBattle.Http/wwwroot/play/lobby-rules.mjs';

test('the same fleet template is expanded separately for each roster seat', () => {
    const rules = startingRules('p1', 'p2', 'escort');
    assert.deepEqual(proposalFleets({ rules }), [
        ['p1', ['fighter', 'fighter', 'tanker']], ['p2', ['fighter', 'fighter', 'tanker']]
    ]);
    rules.parameters['Fleet.Starting'].fleets.p1.pop();
    assert.equal(proposalFleets({ rules })[1][1].length, 3);
    assert.deepEqual(proposalFleets(null), []);
});

test('lobby validation rejects duplicate seats and unsupported templates', () => {
    assert.throws(() => startingRules('p1', 'p1', 'duel'));
    assert.throws(() => startingRules('p1', 'p2', 'constructor'));
    assert.equal(Object.hasOwn(startingRules('p1', '__proto__', 'duel').parameters['Fleet.Starting'].fleets, '__proto__'), true);
});
