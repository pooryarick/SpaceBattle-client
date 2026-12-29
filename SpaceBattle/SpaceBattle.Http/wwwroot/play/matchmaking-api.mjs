export const queuePath = '/matchmaking/queue';
export const queuePollInterval = 2_000;
export const queueRenewInterval = 45_000;

export function validAccountLogin(login) {
    return /^[a-z0-9_-]{3,32}$/i.test(login);
}

export function validAccountPassword(password) {
    return password.length >= 15 && password.length <= 128;
}

function present(value) {
    return typeof value === 'string' && value.trim().length > 0;
}

export function accountSession(login, response, now = Date.now()) {
    if (!present(response?.playerId) || !present(response.accessToken) ||
        !Number.isSafeInteger(response.expiresIn) || response.expiresIn < 1)
        throw new Error('Сервер вернул неполные данные аккаунта.');
    return { login, player: response.playerId, token: response.accessToken, expiresAt: now + response.expiresIn * 1000 };
}

export function readQueueStatus(response, player) {
    if (response?.status === 'idle' || response?.status === 'waiting') return { status: response.status };
    if (response?.status === 'matched' && present(response.gameId) && present(response.opponentId) &&
        response.opponentId !== player && present(response.accessToken))
        return { status: 'matched', gameId: response.gameId, opponentId: response.opponentId, accessToken: response.accessToken };
    throw new Error('Сервер вернул неполные данные подбора.');
}
