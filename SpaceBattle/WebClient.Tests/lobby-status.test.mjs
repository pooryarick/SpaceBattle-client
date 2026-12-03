import test from 'node:test';
import assert from 'node:assert/strict';
import { ApiError } from '../SpaceBattle.Http/wwwroot/play/api.mjs';
import { readLobby } from '../SpaceBattle.Http/wwwroot/play/lobby-status.mjs';

test('a removed lobby with an archived battle is recognized as finished', async () => {
    const calls = [];
    const signal = new AbortController().signal;
    const result = await readLobby(async (path, options) => {
        calls.push(path);
        assert.equal(options.signal, signal);
        if (path.endsWith('/rules')) throw new ApiError(404, 'Unknown lobby.');
        return { data: { archived: true, progress: { isFinished: true }, items: [] } };
    }, 'duel', { signal });
    assert.deepEqual(result, { status: 'archived', proposal: null });
    assert.deepEqual(calls, ['/games/duel/rules', '/games/duel/state']);
});

test('a new game stays available after both reads return 404', async () => {
    const notFound = async () => { throw new ApiError(404, 'Not found.'); };
    assert.deepEqual(await readLobby(notFound, 'duel-2'), { status: 'missing', proposal: null });
});

test('polling an unopened known game skips the state endpoint', async () => {
    const calls = [];
    const result = await readLobby(async path => {
        calls.push(path);
        throw new ApiError(404, 'Unknown lobby.');
    }, 'duel-2', { inspectBattle: false });
    assert.deepEqual(result, { status: 'missing', proposal: null });
    assert.deepEqual(calls, ['/games/duel-2/rules']);
});

test('a live lobby is read directly and access errors are propagated', async () => {
    const proposal = { revision: 1, hasStarted: true };
    assert.deepEqual(await readLobby(async path => {
        assert.equal(path, '/games/duel/rules');
        return { data: proposal };
    }, 'duel'), { status: 'room', proposal });
    const forbidden = new ApiError(403, 'Forbidden.');
    await assert.rejects(readLobby(async () => { throw forbidden; }, 'duel'), error => error === forbidden);
});
