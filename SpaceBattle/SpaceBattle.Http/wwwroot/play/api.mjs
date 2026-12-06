export class ApiError extends Error {
    constructor(status, message, retryAfter = null) {
        super(message);
        this.name = 'ApiError';
        this.status = status;
        this.retryAfter = retryAfter;
    }
}

const statusText = {
    400: 'Сервер отклонил запрос.', 401: 'Проверьте данные входа.', 403: 'У игрока нет доступа.',
    404: 'Запись не найдена.', 409: 'Состояние изменилось.', 422: 'Сервер не смог обработать данные.',
    503: 'Сервер временно занят.'
};

export function createApi(base = new URL('../', import.meta.url), send = globalThis.fetch) {
    const root = new URL(base);
    return async function request(path, { method = 'GET', token, data, text, signal } = {}) {
        signal ??= AbortSignal.timeout(12_000);
        if (!path.startsWith('/') || path.startsWith('//')) throw new TypeError('Expected an API path.');
        const url = new URL(path.slice(1), root);
        if (url.origin !== root.origin || !url.pathname.startsWith(root.pathname)) throw new TypeError('Invalid API path.');
        const headers = { Accept: 'application/json' };
        if (token) headers.Authorization = 'Bearer ' + token;
        if (data !== undefined) headers['Content-Type'] = 'application/json';
        if (text !== undefined) headers['Content-Type'] = 'text/plain; charset=utf-8';
        const response = await send(url, {
            method, headers, signal, cache: 'no-store', redirect: 'error',
            body: data === undefined ? text : JSON.stringify(data)
        });
        const content = await response.text();
        let parsed = null;
        if (content && /(?:\/|\+)json\b/i.test(response.headers.get('content-type') ?? '')) {
            try { parsed = JSON.parse(content); }
            catch { if (response.ok) throw new ApiError(response.status, 'Сервер вернул повреждённый JSON.'); }
        }
        if (!response.ok) {
            const plain = /^text\/plain\b/i.test(response.headers.get('content-type') ?? '') ? content.trim() : null;
            const message = parsed?.error ?? parsed?.reason ?? (typeof parsed === 'string' ? parsed : plain);
            const detail = typeof message === 'string' && response.status < 500 ? message.slice(0, 300) : null;
            const wait = Number(response.headers.get('retry-after'));
            throw new ApiError(response.status, detail || statusText[response.status] || `Ошибка HTTP ${response.status}.`, wait > 0 ? wait : null);
        }
        return { status: response.status, data: parsed };
    };
}

export function tokenClaims(accessToken) {
    try {
        const encoded = accessToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
        const bytes = Uint8Array.from(atob(encoded), value => value.charCodeAt(0));
        const claims = JSON.parse(new TextDecoder().decode(bytes));
        if (typeof claims.sub !== 'string' || typeof claims.game !== 'string' || !Number.isFinite(claims.exp))
            throw new Error('Invalid token claims.');
        return { player: claims.sub, game: claims.game, expiresAt: claims.exp * 1000 };
    } catch {
        throw new Error('Сервер вернул токен без игровых данных.');
    }
}

export const gamePath = game => '/games/' + encodeURIComponent(game);
