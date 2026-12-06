import test from 'node:test';
import assert from 'node:assert/strict';
import { lobbyStep } from '../SpaceBattle.Http/wwwroot/play/lobby-step.mjs';

test('each pilot sees the next action for the rule version reported by the server', () => {
    const first = { confirmedBy: [] };
    const partial = { confirmedBy: ['p1'] };
    const agreed = { confirmedBy: ['p1', 'p2'] };
    assert.equal(lobbyStep('unknown', null, 'p1'), 'loading');
    assert.equal(lobbyStep('missing', null, 'p1'), 'propose');
    assert.equal(lobbyStep('room', first, 'p1'), 'confirm');
    assert.equal(lobbyStep('room', partial, 'p1'), 'wait');
    assert.equal(lobbyStep('room', partial, 'p2'), 'confirm');
    assert.equal(lobbyStep('room', agreed, 'p2'), 'start');
    assert.equal(lobbyStep('room', { ...agreed, hasStarted: true }, 'p1'), 'battle');
    assert.equal(lobbyStep('running', null, 'p1'), 'battle');
    assert.equal(lobbyStep('archived', null, 'p1'), 'finished');
    assert.equal(lobbyStep('finished', null, 'p1'), 'finished');
});
