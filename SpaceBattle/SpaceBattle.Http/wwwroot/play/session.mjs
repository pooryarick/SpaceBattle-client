import { ApiError, createApi, tokenClaims } from './api.mjs';
import { announce, byId, resetNavigation, showPage } from './shell.mjs';

const request = createApi();
const form = byId('sign-in');
const message = byId('session-message');
const submit = byId('sign-in-submit');
const joinMode = byId('sign-in-join');
const createMode = byId('sign-in-create');
const visibility = byId('sign-in-visibility');
const createGamePath = '/local/games/from-login';
const observers = new Set();
const passwordField = form.elements.password;
const initialGame = new URL(location.href).searchParams.get('game');
let invitationGame = initialGame?.length <= form.elements.game.maxLength ? initialGame.trim() : null;
let active = null;
let expires;
let creating = false;
let canCreate = false;

export const getSession = () => active;

export function observeSession(observer) {
    observers.add(observer);
    observer(active);
    return () => observers.delete(observer);
}

function display(session) {
    form.hidden = Boolean(session);
    byId('signed-in').hidden = !session;
    byId('sign-in-modes').hidden = Boolean(session) || !canCreate;
    const connection = byId('connection');
    connection.textContent = session ? session.player : 'Вход не выполнен';
    connection.title = session?.player ?? '';
    connection.dataset.tone = session ? 'good' : 'muted';
    byId('pilot-session').textContent = session?.player ?? '';
    byId('account-game').textContent = session?.game ?? '';
    renderTitle();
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

function renderTitle() {
    const invited = !creating && invitationGame && form.elements.game.value.trim() === invitationGame;
    byId('sign-in-title').textContent = active ? 'Аккаунт' : creating ? 'Новая партия' : invited ? 'Вход по приглашению' : 'Вход в партию';
    byId('sign-in-guide').textContent = active ? 'Вы можете вернуться в лобби текущей партии.'
        : creating ? 'Введите данные своего аккаунта и ID соперника. Созданная партия откроется сразу после входа.'
            : invited ? 'ID партии уже заполнен. Войдите под своей учётной записью, чтобы принять приглашение.'
                : 'Войдите под своей учётной записью, чтобы открыть лобби партии.';
    byId('sign-in-game-hint').textContent = invited ? 'ID заполнен из ссылки-приглашения.'
        : 'Укажите ID, который вы получили от организатора.';
}

function feedback(text, error = false) {
    message.textContent = text;
    message.dataset.error = String(error);
}

function showCreateMode(enabled) {
    creating = enabled;
    byId('sign-in-game').hidden = form.elements.game.disabled = creating;
    byId('sign-in-opponent').hidden = form.elements.opponent.disabled = !creating;
    joinMode.setAttribute('aria-pressed', String(!creating));
    createMode.setAttribute('aria-pressed', String(creating));
    submit.textContent = creating ? 'Создать партию' : 'Войти';
    feedback('');
    renderTitle();
}

function showPassword(visible) {
    passwordField.type = visible ? 'text' : 'password';
    visibility.firstChild.textContent = visible ? 'Скрыть' : 'Показать';
}

export function chooseGame() {
    const hint = 'Введите ID новой партии, доступной вашему игроку.';
    const address = new URL(location.href);
    if (address.searchParams.has('game')) {
        address.searchParams.delete('game');
        history.replaceState(null, '', address);
    }
    invitationGame = null;
    form.elements.game.value = '';
    showCreateMode(false);
    endSession(hint, { replace: true });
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
    const gameField = form.elements[creating ? 'opponent' : 'game'];
    const gameValue = gameField.value.trim();
    if (!login || !password.trim() || !gameValue) {
        feedback(creating ? 'Заполните логин, пароль и ID соперника.' : 'Заполните логин, пароль и ID партии.', true);
        (!login ? form.elements.login : !password.trim() ? passwordField : gameField).focus();
        return;
    }
    submit.disabled = joinMode.disabled = createMode.disabled = true;
    form.setAttribute('aria-busy', 'true');
    submit.textContent = creating ? 'Создаём партию…' : 'Входим…';
    feedback('');
    try {
        if (creating) {
            const { data } = await request(createGamePath, { method: 'POST', data: { login, password, opponent: gameValue } });
            enterCreatedGame(data?.gameId, data?.accessToken, gameValue);
            showCreateMode(false);
            announce('Партия создана. Отправьте сопернику ссылку из раздела «Приглашение».');
        } else {
            const { data } = await request('/auth/player-token', { method: 'POST', data: { game: gameValue, login, password } });
            setSession(gameSession(gameValue, data?.accessToken));
            announce('');
        }
        showPage('lobby');
    } catch (error) {
        const explanation = {
            401: 'Проверьте логин и пароль.',
            403: creating ? 'Эта учётная запись не может создавать партии.' : 'У вашей учётной записи нет доступа к этой партии. Проверьте ID или ссылку.',
            502: 'Сервер SpaceBattle недоступен. Повторите попытку чуть позже.'
        }[error.status];
        feedback(explanation ?? (error.name === 'TimeoutError' ? 'Сервер не ответил вовремя. Повторите попытку.' : error.message), true);
    } finally {
        if (active) passwordField.value = '';
        showPassword(false);
        submit.textContent = creating ? 'Создать партию' : 'Войти';
        form.removeAttribute('aria-busy');
        submit.disabled = joinMode.disabled = createMode.disabled = false;
    }
});

joinMode.addEventListener('click', () => showCreateMode(false));
createMode.addEventListener('click', () => showCreateMode(true));
visibility.addEventListener('click', () => showPassword(passwordField.type === 'password'));
form.addEventListener('input', () => {
    if (message.dataset.error === 'true') feedback('');
});
form.elements.game.addEventListener('input', renderTitle);
form.elements.game.value = invitationGame ?? '';
display(null);
request(createGamePath).then(({ status }) => {
    canCreate = status === 204;
    display(active);
}, () => {});

byId('sign-out').addEventListener('click', () => endSession('Вы вышли из аккаунта.'));
