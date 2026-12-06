import test from 'node:test';
import assert from 'node:assert/strict';
import { ApiError, createApi, gamePath, tokenClaims } from '../SpaceBattle.Http/wwwroot/play/api.mjs';

test('requests use the deployment root, JSON and the game-scoped token', async () => {
    const api = createApi('https://local.test/base/', async (url, options) => {
        assert.equal(url.href, 'https://local.test/base/games/a%20b/rules');
        assert.equal(options.headers.Authorization, 'Bearer token');
        assert.equal(options.headers['Content-Type'], 'application/json');
        assert.equal(options.body, '{"parameters":{}}');
        assert.equal(options.redirect, 'error');
        return Response.json({ revision: 1 });
    });
    assert.deepEqual(await api(gamePath('a b') + '/rules', { method: 'PUT', data: { parameters: {} }, token: 'token' }),
        { status: 200, data: { revision: 1 } });
    await assert.rejects(api('//other.test/run'), TypeError);
    await assert.rejects(api('/../outside'), TypeError);
});

test('overload preserves Retry-After, and empty responses stay empty', async () => {
    const api = createApi('https://local.test/', async url => url.pathname === '/full'
        ? new Response('unavailable', { status: 503, headers: { 'Retry-After': '2' } })
        : new Response(null, { status: 204 }));
    await assert.rejects(api('/full'), error => error instanceof ApiError && error.status === 503 && error.retryAfter === 2);
    assert.deepEqual(await api('/empty'), { status: 204, data: null });
});

test('pilot identity handles UTF-8 and incomplete JWT claims', () => {
    const encoded = Buffer.from(JSON.stringify({ sub: 'Пилот', game: 'дуэль', exp: 155 })).toString('base64url');
    assert.deepEqual(tokenClaims('header.' + encoded + '.signature'), { player: 'Пилот', game: 'дуэль', expiresAt: 155000 });
    assert.throws(() => tokenClaims('invalid'));
});

test('rule validation can return an explanatory plain text error', async () => {
    const api = createApi('https://local.test/', async () =>
        new Response('Unknown game plugin.', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }));
    await assert.rejects(api('/games/duel/rules', { method: 'PUT', data: {} }),
        error => error instanceof ApiError && error.status === 404 && error.message === 'Unknown game plugin.');
});
