import { ApiError, createApi, tokenClaims } from './api.mjs';
import { announce, byId, resetNavigation, showPage } from './shell.mjs';

const request = createApi();
const form = byId('sign-in');
const message = byId('session-message');
const submit = byId('sign-in-submit');
const switchMode = byId('sign-in-switch');
const createGamePath = '/local/games/from-login';
const observers = new Set();
let active = null;
let expires;
let creating = false;

export const getSession = () => active;

export function observeSession(observer) {
    observers.add(observer);
    observer(active);
    return () => observers.delete(observer);
}

function display(session) {
    form.hidden = Boolean(session);
    byId('signed-in').hidden = !session;
    const connection = byId('connection');
    connection.textContent = session ? session.player : 'Вход не выполнен';
    connection.dataset.tone = session ? 'good' : 'muted';
    byId('pilot-session').textContent = session ? `${session.player} · партия ${session.game}` : '';
}

function setSession(next) {
    clearTimeout(expires);
    active = next;
    display(next);
    for (const observer of observers) observer(next);
    resetNavigation(Boolean(next));
    if (next) {
        expires = setTimeout(() => endSession('Срок сеанса истёк. Войдите снова, чтобы вернуться к партии.'),
            Math.max(0, next.expiresAt - Date.now()));
    }
}

function endSession(reason, options) {
    setSession(null);
    announce(reason);
    showPage('login', options);
}

function showCreateMode(enabled) {
    creating = enabled;
    byId('sign-in-game').hidden = form.elements.game.disabled = enabled;
    byId('sign-in-opponent').hidden = form.elements.opponent.disabled = !enabled;
    byId('sign-in-title').textContent = enabled ? 'Создание партии' : 'Вход в партию';
    submit.textContent = enabled ? 'Создать партию' : 'Войти';
    switchMode.textContent = enabled ? 'Войти по ID партии' : 'Создать партию';
    message.textContent = '';
}

export function chooseGame() {
    const hint = 'Введите ID новой партии, доступной вашему игроку.';
    const address = new URL(location.href);
    if (address.searchParams.has('game')) {
        address.searchParams.delete('game');
        history.replaceState(null, '', address);
    }
    endSession(hint, { replace: true });
    showCreateMode(false);
    form.elements.game.value = '';
    message.textContent = hint;
    message.dataset.error = 'false';
    form.elements.game.focus();
}

function gameSession(game, accessToken) {
    const claims = tokenClaims(accessToken);
    if (claims.game !== game || claims.expiresAt <= Date.now()) throw new Error('Токен для этой партии недействителен.');
    return { ...claims, token: accessToken };
}

export function enterCreatedGame(game, accessToken, invitedOpponent) {
    const next = gameSession(game, accessToken);
    if (active && next.player !== active.player) throw new Error('Сервер выдал токен другому пилоту.');
    next.invitedOpponent = invitedOpponent;
    const address = new URL(location.href);
    address.searchParams.set('game', game);
    history.replaceState(null, '', address);
    form.elements.game.value = game;
    setSession(next);
    return next;
}

export async function callGame(path, options = {}) {
    const session = active;
    if (!session) throw new ApiError(401, 'Войдите в игру.');
    try {
        return await request(path, { ...options, token: session.token });
    } catch (error) {
        if (error.status === 401 && session === active)
            endSession('Срок сеанса истёк. Войдите снова, чтобы вернуться к партии.');
        throw error;
    }
}

form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submit.disabled || active) return;
    const fields = new FormData(form);
    const login = fields.get('login').trim();
    const password = fields.get('password');
    submit.disabled = switchMode.disabled = true;
    message.textContent = creating ? 'Создаю партию…' : 'Подключение…';
    message.dataset.error = 'false';
    try {
        if (creating) {
            const opponent = fields.get('opponent').trim();
            const { data } = await request(createGamePath, { method: 'POST', data: { login, password, opponent } });
            enterCreatedGame(data?.gameId, data?.accessToken, opponent);
            showCreateMode(false);
            announce('Партия создана. Отправьте сопернику ссылку из лобби и загрузите программу.');
            showPage('lobby');
        } else {
            const game = fields.get('game').trim();
            const { data } = await request('/auth/player-token', { method: 'POST', data: { game, login, password } });
            setSession(gameSession(game, data?.accessToken));
            message.textContent = '';
            announce('');
            showPage('bots');
        }
    } catch (error) {
        message.textContent = error.message;
        message.dataset.error = 'true';
    } finally {
        form.elements.password.value = '';
        submit.disabled = switchMode.disabled = false;
    }
});

switchMode.addEventListener('click', () => {
    showCreateMode(!creating);
    form.elements[creating ? 'opponent' : 'game'].focus();
});
request(createGamePath).then(({ status }) => { switchMode.hidden = status !== 204; }, () => {});

byId('sign-out').addEventListener('click', () => endSession('Вы вышли из аккаунта.'));
