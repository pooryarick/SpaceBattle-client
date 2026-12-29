import assert from 'node:assert/strict';
import test from 'node:test';
import { accountSession, readQueueStatus, validAccountLogin, validAccountPassword }
    from '../SpaceBattle.Http/wwwroot/play/matchmaking-api.mjs';

test('account forms use the server credential rules', () => {
    assert.equal(validAccountLogin('Pilot_1-2'), true);
    for (const login of ['pi', 'a'.repeat(33), 'space pilot', 'пилот']) assert.equal(validAccountLogin(login), false);
    assert.equal(validAccountPassword('a'.repeat(15)), true);
    assert.equal(validAccountPassword('a'.repeat(128)), true);
    assert.equal(validAccountPassword('a'.repeat(14)), false);
    assert.equal(validAccountPassword('a'.repeat(129)), false);
});

test('account sessions accept opaque tokens and track the announced lifetime', () => {
    const response = { playerId: 'player-1', accessToken: 'opaque-account', expiresIn: 3600 };
    assert.deepEqual(accountSession('pilot', response, 5000),
        { login: 'pilot', player: 'player-1', token: 'opaque-account', expiresAt: 3_605_000 });
    assert.throws(() => accountSession('pilot', { ...response, expiresIn: 0 }));
});

test('only complete assignments with a distinct opponent can open a matched lobby', () => {
    for (const status of ['idle', 'waiting']) assert.deepEqual(readQueueStatus({ status }, 'p1'), { status });
    const match = { status: 'matched', gameId: 'match-1', opponentId: 'p2', accessToken: 'game-token' };
    assert.deepEqual(readQueueStatus(match, 'p1'), match);
    assert.throws(() => readQueueStatus({ ...match, accessToken: '' }, 'p1'));
    assert.throws(() => readQueueStatus({ ...match, opponentId: 'p1' }, 'p1'));
    assert.throws(() => readQueueStatus({ status: 'unknown' }, 'p1'));
});
