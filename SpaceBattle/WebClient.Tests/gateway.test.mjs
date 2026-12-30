import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import test from 'node:test';
import { createClientServer } from '../../server.mjs';

async function listen(t, server) {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise(resolve => server.close(resolve)));
    return 'http://127.0.0.1:' + server.address().port;
}

test('client serves browser assets and forwards only the required API routes', async t => {
    const calls = [];
    const backend = await listen(t, http.createServer(async (request, response) => {
        const chunks = [];
        for await (const chunk of request) chunks.push(chunk);
        calls.push({
            method: request.method, url: request.url, authorization: request.headers.authorization,
            lab: request.headers['x-spacebattle-lab'], body: Buffer.concat(chunks).toString()
        });
        response.writeHead(202, { 'Content-Type': 'application/json', 'Retry-After': '2' });
        response.end('{"ok":true}');
    }));
    const client = await listen(t, createClientServer(backend + '/server'));

    for (const page of ['/play/', '/dashboard/']) {
        const response = await fetch(client + page);
        assert.equal(response.status, 200);
        assert.match(response.headers.get('content-type'), /text\/html/);
        assert.match(await response.text(), /SpaceBattle/);
    }
    const script = await fetch(client + '/play/session.mjs', { method: 'HEAD' });
    assert.equal(script.status, 200);
    assert.match(script.headers.get('content-type'), /javascript/);
    assert.equal(await script.text(), '');

    const catalog = await fetch(client + '/rule-library');
    assert.equal(catalog.status, 202);
    await catalog.text();
    const packageDetails = await fetch(client + '/rule-library/plugins/test-v1');
    assert.equal(packageDetails.status, 202);
    await packageDetails.text();
    const preview = await fetch(client + '/games/my%20game/rules/2/preview', {
        headers: { Authorization: 'Bearer token' }
    });
    assert.equal(preview.status, 202);
    await preview.text();
    const upload = await fetch(client + '/rule-library/plugins/test-v1', { method: 'PUT', body: 'dll' });
    assert.equal(upload.status, 404);
    const body = '{"plugins":["battle-v1"],"parameters":{"Programs.Automatic":true},"availableActions":[]}';
    const rules = await fetch(client + '/games/my%20game/rules?revision=2', {
        method: 'PUT', headers: { Authorization: 'Bearer token', 'Content-Type': 'application/json' }, body
    });
    assert.equal(rules.status, 202);
    assert.equal(rules.headers.get('retry-after'), '2');
    assert.deepEqual(await rules.json(), { ok: true });

    const run = await fetch(client + '/dashboard/lab/runs', {
        method: 'POST', headers: { 'X-SpaceBattle-Lab': '1' }, body: '{}'
    });
    assert.equal(run.status, 202);
    await run.text();

    const capability = await fetch(client + '/local/games', { headers: { Authorization: 'Bearer creator' } });
    assert.equal(capability.status, 202);
    await capability.text();
    const game = await fetch(client + '/local/games', {
        method: 'POST', headers: { Authorization: 'Bearer creator', 'Content-Type': 'application/json' },
        body: '{"opponent":"p2"}'
    });
    assert.equal(game.status, 202);
    await game.text();

    const creationCapability = await fetch(client + '/local/games/from-login');
    assert.equal(creationCapability.status, 202);
    await creationCapability.text();
    const credentials = JSON.stringify({ login: 'alice', password: 'test-password', opponent: 'p2' });
    const creation = await fetch(client + '/local/games/from-login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: credentials
    });
    assert.equal(creation.status, 202);
    assert.equal(creation.headers.get('cache-control'), 'no-store');
    await creation.text();
    const crossOriginCreation = await fetch(client + '/local/games/from-login', {
        method: 'POST', headers: { Origin: 'https://other.test', 'Content-Type': 'application/json' }, body: credentials
    });
    assert.equal(crossOriginCreation.status, 403);
    await crossOriginCreation.text();

    const transfer = await fetch(client + '/games/my%20game/transfer', { method: 'POST' });
    assert.equal(transfer.status, 404);
    const battleHeaders = { Authorization: 'Bearer pilot' };
    const replay = await fetch(client + '/games/my%20game/replay?after=12', { headers: battleHeaders });
    assert.equal(replay.status, 202);
    assert.deepEqual(await replay.json(), { ok: true });
    const aborted = await fetch(client + '/games/my%20game/abort', { method: 'POST', headers: battleHeaders });
    assert.equal(aborted.status, 202);
    await aborted.text();
    const crossOrigin = await fetch(client + '/messages', { method: 'POST', headers: { Origin: 'https://other.test' } });
    assert.equal(crossOrigin.status, 403);
    assert.deepEqual(calls, [
        { method: 'GET', url: '/server/rule-library', authorization: undefined, lab: undefined, body: '' },
        { method: 'GET', url: '/server/rule-library/plugins/test-v1', authorization: undefined, lab: undefined, body: '' },
        { method: 'GET', url: '/server/games/my%20game/rules/2/preview', authorization: 'Bearer token', lab: undefined, body: '' },
        { method: 'PUT', url: '/server/games/my%20game/rules?revision=2', authorization: 'Bearer token', lab: undefined, body },
        { method: 'POST', url: '/server/dashboard/lab/runs', authorization: undefined, lab: '1', body: '{}' },
        { method: 'GET', url: '/server/local/games', authorization: 'Bearer creator', lab: undefined, body: '' },
        { method: 'POST', url: '/server/local/games', authorization: 'Bearer creator', lab: undefined, body: '{"opponent":"p2"}' },
        { method: 'GET', url: '/server/local/games/from-login', authorization: undefined, lab: undefined, body: '' },
        { method: 'POST', url: '/server/local/games/from-login', authorization: undefined, lab: undefined, body: credentials },
        { method: 'GET', url: '/server/games/my%20game/replay?after=12', authorization: 'Bearer pilot', lab: undefined, body: '' },
        { method: 'POST', url: '/server/games/my%20game/abort', authorization: 'Bearer pilot', lab: undefined, body: '' }
    ]);
});

test('the client serves its interface without providing routes for manual orders', async t => {
    const backend = await listen(t, http.createServer(request => request.socket.destroy()));
    const client = await listen(t, createClientServer(backend));
    const page = await fetch(client + '/');
    assert.equal(new URL(page.url).pathname, '/play/');
    const markup = await page.text();
    assert.match(markup, /SpaceBattle/);
    assert.doesNotMatch(markup, /training|Учебн|order-actions|bot-run/);
    const removed = await fetch(client + '/play/orders.mjs');
    assert.equal(removed.status, 404);
    await removed.text();

    const order = await fetch(client + '/messages', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gameId: 'duel', command: 'FleetOrder', args: { id: 'a', action: 'Movement' } })
    });
    assert.equal(order.status, 404);
    assert.match((await order.json()).error, /Маршрут/);
    const manualTurn = await fetch(client + '/games/duel/program/run', { method: 'POST' });
    assert.equal(manualTurn.status, 404);
    await manualTurn.text();
});

test('operator transfer goes to the generic operations API with the bearer token', async t => {
    const calls = [];
    const backend = await listen(t, http.createServer(async (request, response) => {
        const chunks = [];
        for await (const chunk of request) chunks.push(chunk);
        calls.push([request.method, request.url, request.headers.authorization, Buffer.concat(chunks).toString()]);
        if (request.method === 'POST') { response.writeHead(204).end(); return; }
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end('{"games":["duel"],"destinations":["backup"]}');
    }));
    const client = await listen(t, createClientServer(backend + '/engine/'));
    const auth = { Authorization: 'Bearer operator' };
    const options = await fetch(client + '/operations/transfers', { headers: auth });
    assert.deepEqual(await options.json(), { games: ['duel'], destinations: ['backup'] });
    const body = '{"gameId":"duel","destination":"backup"}';
    const moved = await fetch(client + '/operations/transfers', {
        method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body
    });
    assert.equal(moved.status, 204);
    const blocked = await fetch(client + '/operations/transfers', {
        method: 'POST', headers: { ...auth, Origin: 'https://other.test' }, body
    });
    assert.equal(blocked.status, 403);
    await blocked.text();
    assert.deepEqual(calls, [
        ['GET', '/engine/operations/transfers', auth.Authorization, ''],
        ['POST', '/engine/operations/transfers', auth.Authorization, body]
    ]);
});

test('account credentials and authenticated queue operations reach the current server routes', async t => {
    const calls = [];
    const backend = await listen(t, http.createServer(async (request, response) => {
        const chunks = [];
        for await (const chunk of request) chunks.push(chunk);
        calls.push([request.method, request.url, request.headers.authorization, Buffer.concat(chunks).toString()]);
        response.writeHead(request.method === 'DELETE' ? 204 : 200).end();
    }));
    const client = await listen(t, createClientServer(backend + '/server/'));
    const credentials = JSON.stringify({ login: 'pilot-one', password: 'a test account passphrase' });
    for (const action of ['register', 'login']) {
        const response = await fetch(client + '/auth/' + action, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: credentials
        });
        assert.equal(response.status, 200);
        assert.equal(response.headers.get('cache-control'), 'no-store');
    }

    const headers = { Authorization: 'Bearer opaque-account-token' };
    for (const method of ['GET', 'POST', 'DELETE']) {
        const response = await fetch(client + '/matchmaking/queue', { method, headers });
        assert.equal(response.status, method === 'DELETE' ? 204 : 200);
    }
    const crossOrigin = await fetch(client + '/matchmaking/queue', {
        method: 'DELETE', headers: { ...headers, Origin: 'https://other.test' }
    });
    assert.equal(crossOrigin.status, 403);
    const unsupported = await fetch(client + '/matchmaking/queue/admin', { method: 'DELETE', headers });
    assert.equal(unsupported.status, 404);
    assert.deepEqual(calls, [
        ['POST', '/server/auth/register', undefined, credentials],
        ['POST', '/server/auth/login', undefined, credentials],
        ['GET', '/server/matchmaking/queue', headers.Authorization, ''],
        ['POST', '/server/matchmaking/queue', headers.Authorization, ''],
        ['DELETE', '/server/matchmaking/queue', headers.Authorization, '']
    ]);
});
