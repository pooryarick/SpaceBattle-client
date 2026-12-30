import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import { pathToFileURL } from 'node:url';
import { pipeline } from 'node:stream';

const webRoot = new URL('./SpaceBattle/SpaceBattle.Http/wwwroot/', import.meta.url);
const types = {
    html: 'text/html; charset=utf-8',
    css: 'text/css; charset=utf-8',
    js: 'text/javascript; charset=utf-8',
    mjs: 'text/javascript; charset=utf-8'
};
const matchmakingQueue = /^\/matchmaking\/queue$/;
const routes = {
    GET: [
        matchmakingQueue,
        /^\/local\/games(?:\/from-login)?$/,
        /^\/programs\/languages$/,
        /^\/players\/me\/program$/,
        /^\/rule-library(?:\/plugins\/[^/]+)?$/,
        /^\/games\/[^/]+\/(?:rules(?:\/\d+\/preview)?|state|result|replay|orders\/[\da-f-]+)$/i,
        /^\/dashboard\/(?:api|lab\/runs(?:\/[\da-f-]+)?)$/i,
        /^\/operations\/transfers$/
    ],
    POST: [
        matchmakingQueue,
        /^\/local\/games(?:\/from-login)?$/,
        /^\/auth\/(?:player-token|login|register)$/,
        /^\/games\/[^/]+\/abort$/i,
        /^\/games\/[^/]+\/rules\/(?:lobby|\d+\/(?:confirm|start))$/,
        /^\/dashboard\/lab\/runs(?:\/[\da-f-]+\/stop)?$/i,
        /^\/operations\/transfers$/
    ],
    PUT: [/^\/games\/[^/]+\/rules$/, /^\/players\/me\/program\/[^/]+$/],
    DELETE: [matchmakingQueue]
};
const localHosts = new Set(['127.0.0.1', 'localhost', '[::1]']);
const requestHeaders = ['accept', 'authorization', 'content-type', 'content-length', 'x-spacebattle-lab'];
const responseHeaders = ['content-type', 'content-length', 'content-encoding', 'location', 'retry-after', 'www-authenticate'];

function headersFrom(headers, names) {
    return Object.fromEntries(names.filter(name => headers[name] !== undefined).map(name => [name, headers[name]]));
}

function status(response, code, error) {
    response.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
    response.end(JSON.stringify({ error }));
}

function proxy(request, response, base, url) {
    const target = new URL(base);
    target.pathname = base.pathname + url.pathname.slice(1);
    target.search = url.search;
    const transport = target.protocol === 'https:' ? https : http;
    const upstream = transport.request(target, {
        method: request.method,
        headers: headersFrom(request.headers, requestHeaders),
        timeout: 45_000
    }, result => {
        response.writeHead(result.statusCode, headersFrom(result.headers, responseHeaders));
        pipeline(result, response, () => {});
    });
    upstream.on('timeout', () => upstream.destroy(new Error('API timeout')));
    upstream.on('error', () => {
        if (!response.headersSent && !response.destroyed)
            status(response, 502, 'Нет ответа от API SpaceBattle.');
        else
            response.destroy();
    });
    response.on('close', () => {
        if (!response.writableFinished) upstream.destroy();
    });
    request.on('error', () => upstream.destroy());
    request.pipe(upstream);
}

async function serveAsset(request, response, pathname) {
    if (['/', '/play', '/dashboard'].includes(pathname)) {
        response.writeHead(308, { Location: pathname === '/' ? '/play/' : pathname + '/' });
        response.end();
        return;
    }

    const asset = /^\/(play|dashboard)\/(?:([a-z0-9][a-z0-9-]*\.(?:html|css|m?js)))?$/.exec(pathname);
    if (!asset) {
        status(response, 404, 'Страница не найдена.');
        return;
    }

    const name = asset[2] ?? 'index.html';
    const file = new URL(asset[1] + '/' + name, webRoot);
    const info = await stat(file).catch(error => {
        if (error.code !== 'ENOENT') throw error;
    });
    if (!info?.isFile()) {
        status(response, 404, 'Файл не найден.');
        return;
    }

    response.writeHead(200, {
        'Content-Type': types[name.split('.').at(-1)],
        'Content-Length': info.size,
        'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
    });
    if (request.method === 'HEAD') response.end();
    else pipeline(createReadStream(file), response, () => {});
}

export function createClientServer(apiUrl) {
    const base = new URL(apiUrl);
    if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password || base.search || base.hash)
        throw new TypeError('SPACEBATTLE_API_URL должен быть адресом HTTP(S) без учётных данных, запроса и фрагмента.');
    if (!base.pathname.endsWith('/')) base.pathname += '/';

    return http.createServer(async (request, response) => {
        response.setHeader('Cache-Control', 'no-store');
        response.setHeader('X-Content-Type-Options', 'nosniff');
        response.setHeader('Referrer-Policy', 'no-referrer');
        try {
            const origin = new URL('http://' + (request.headers.host ?? ''));
            if (!localHosts.has(origin.hostname) || origin.username || origin.password || origin.pathname !== '/' ||
                origin.search || origin.hash ||
                (request.headers.origin && request.headers.origin !== origin.origin)) {
                status(response, 403, 'Запрос должен поступить с локального адреса клиента.');
                return;
            }
            if (!request.url.startsWith('/') || request.url.startsWith('//') || request.url.includes('\\')) {
                status(response, 400, 'Некорректный адрес запроса.');
                return;
            }
            const url = new URL(request.url, origin);
            if (routes[request.method]?.some(route => route.test(url.pathname)))
                proxy(request, response, base, url);
            else if (request.method === 'GET' || request.method === 'HEAD')
                await serveAsset(request, response, url.pathname);
            else
                status(response, 404, 'Маршрут не найден.');
        } catch {
            if (!response.headersSent) status(response, 500, 'Клиентский хост не смог обработать запрос.');
            else response.destroy();
        }
    });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const host = '127.0.0.1';
    const port = Number(process.env.SPACEBATTLE_CLIENT_PORT ?? 5081);
    const server = createClientServer(process.env.SPACEBATTLE_API_URL ?? 'http://127.0.0.1:5000');
    server.listen(port, host, () => {
        const url = `http://${host}:${server.address().port}`;
        console.log(`Игра ${url}/play/\nДашборд ${url}/dashboard/`);
    });
}
