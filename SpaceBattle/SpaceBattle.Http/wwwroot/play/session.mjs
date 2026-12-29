import { ApiError, createApi, tokenClaims } from './api.mjs';
import { accountSession, queuePath, readQueueStatus, validAccountLogin, validAccountPassword } from './matchmaking-api.mjs';
import { announce, byId, resetNavigation, showPage } from './shell.mjs';

const request = createApi();
const form = byId('sign-in');
const message = byId('session-message');
const submit = byId('sign-in-submit');
const joinMode = byId('sign-in-join');
const createMode = byId('sign-in-create');
const visibility = byId('sign-in-visibility');
const accountForm = byId('account-form');
const accountSubmit = byId('account-submit');
const accountLoginMode = byId('account-login-mode');
const accountRegisterMode = byId('account-register-mode');
const accountVisibility = byId('account-visibility');
const accountPassword = accountForm.elements.password;
const openLocalAccess = byId('local-access-open');
const closeLocalAccess = byId('local-access-back');
const createGamePath = '/local/games/from-login';
const observers = new Set();
const accountObservers = new Set();
const passwordField = form.elements.password;
const initialGame = new URL(location.href).searchParams.get('game');
let invitationGame = initialGame?.length <= form.elements.game.maxLength ? initialGame.trim() : null;
let active = null;
let account = null;
let expires;
let accountExpires;
let legacyAccess = Boolean(invitationGame);
let registering = false;
let creating = false;
let canCreate = false;

export const getSession = () => active;
export const getAccount = () => account;

export function observeSession(observer) {
    observers.add(observer);
    observer(active);
    return () => observers.delete(observer);
}

export function observeAccount(observer) {
    accountObservers.add(observer);
    observer(account);
    return () => accountObservers.delete(observer);
}

function display() {
    const localGame = active && !active.matched;
    byId('account-access').hidden = legacyAccess || Boolean(account);
    byId('account-signed-in').hidden = !account;
    byId('legacy-access').hidden = !legacyAccess || Boolean(account);
    byId('account-name').textContent = account?.login ?? '';
    byId('account-player').textContent = account?.player ?? '';
    form.hidden = Boolean(localGame);
    byId('signed-in').hidden = !localGame;
    closeLocalAccess.hidden = Boolean(localGame);
    byId('sign-in-modes').hidden = Boolean(localGame) || !canCreate;
    const player = active?.player ?? account?.login;
    const connection = byId('connection');
    connection.textContent = player ?? 'Вход не выполнен';
    connection.title = player ?? '';
    connection.dataset.tone = player ? 'good' : 'muted';
    byId('pilot-session').textContent = localGame ? active.player : '';
    byId('account-game').textContent = localGame ? active.game : '';
    renderTitle();
}

function setSession(next) {
    clearTimeout(expires);
    active = next;
    display();
    for (const observer of observers) observer(next);
    resetNavigation(Boolean(next));
    if (next && !next.matched) {
        expires = setTimeout(() => endSession('Срок сеанса истёк. Войдите снова, чтобы вернуться к партии.'),
            Math.max(0, next.expiresAt - Date.now()));
    }
}

function setAccount(next) {
    clearTimeout(accountExpires);
    account = next;
    if (next) {
        clearInvitation();
        legacyAccess = false;
        accountExpires = setTimeout(() => signOutAccount('Сеанс аккаунта истёк. Войдите снова, чтобы вернуться к подбору или партии.'),
            Math.max(0, next.expiresAt - Date.now()));
    }
    display();
    for (const observer of accountObservers) observer(next);
}

export function signOutAccount(reason = 'Вы вышли из аккаунта.') {
    setAccount(null);
    if (active?.matched) setSession(null);
    announce(reason);
    showPage('login');
}

export async function callAccount(path, options = {}) {
    const currentAccount = account;
    if (!currentAccount) throw new ApiError(401, 'Войдите в аккаунт.');
    try {
        return await request(path, { ...options, token: currentAccount.token });
    } catch (error) {
        if (error.status === 401 && currentAccount === account)
            signOutAccount('Сеанс аккаунта истёк. Войдите снова, чтобы вернуться к подбору или партии.');
        throw error;
    }
}

function endSession(reason, options) {
    setSession(null);
    announce(reason);
    showPage('login', options);
}

function renderTitle() {
    if (account || !legacyAccess) {
        byId('sign-in-title').textContent = account ? 'Аккаунт' : registering ? 'Регистрация пилота' : 'Вход в аккаунт';
        byId('sign-in-guide').textContent = account ? ''
            : registering ? 'Создайте аккаунт, чтобы участвовать в подборе соперников.'
                : 'Войдите, чтобы найти соперника для дуэли.';
        return;
    }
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
    setPasswordVisibility(passwordField, visibility, visible);
}

function setPasswordVisibility(field, button, visible) {
    field.type = visible ? 'text' : 'password';
    button.firstChild.textContent = visible ? 'Скрыть' : 'Показать';
}

function showLegacyAccess(open) {
    legacyAccess = open;
    feedback('');
    display();
}

function clearInvitation() {
    const address = new URL(location.href);
    if (address.searchParams.has('game')) {
        address.searchParams.delete('game');
        history.replaceState(null, '', address);
    }
    invitationGame = null;
}

export function chooseGame() {
    if (active?.matched) {
        showPage('login');
        return;
    }
    const hint = 'Введите ID новой партии, доступной вашему игроку.';
    clearInvitation();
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

export function enterMatchedGame(match) {
    if (!account) throw new Error('Войдите в аккаунт.');
    const next = gameSession(match.gameId, match.accessToken);
    if (next.player !== account.player) throw new Error('Сервер выдал игровой токен другому пилоту.');
    if (active?.matched && active.game === match.gameId) {
        active.token = next.token;
        active.expiresAt = next.expiresAt;
    } else {
        setSession({ ...next, matched: true, invitedOpponent: match.opponentId });
    }
    announce('');
    showPage('lobby');
}

export function clearMatchedGame() {
    if (active?.matched) setSession(null);
}

async function renewGameToken(session, previousToken) {
    if (session !== active) throw new ApiError(401, 'Игровой сеанс завершён.');
    if (session.token !== previousToken) return;
    session.renewal ??= (async () => {
        const { data } = await callAccount(queuePath);
        const match = readQueueStatus(data, session.player);
        if (match.status !== 'matched' || match.gameId !== session.game)
            throw new ApiError(401, 'Назначение для этой партии больше недоступно.');
        const next = gameSession(match.gameId, match.accessToken);
        if (next.player !== session.player) throw new Error('Сервер выдал игровой токен другому пилоту.');
        if (session !== active) throw new ApiError(401, 'Игровой сеанс завершён.');
        session.token = next.token;
        session.expiresAt = next.expiresAt;
    })().finally(() => { delete session.renewal; });
    await session.renewal;
}

export async function callGame(path, options = {}) {
    const session = active;
    if (!session) throw new ApiError(401, 'Войдите в игру.');
    try {
        if (session.matched && session.expiresAt <= Date.now()) await renewGameToken(session, session.token);
        const token = session.token;
        try {
            return await request(path, { ...options, token });
        } catch (error) {
            if (error.status !== 401 || !session.matched || options.signal?.aborted || session !== active) throw error;
            await renewGameToken(session, token);
            return await request(path, { ...options, token: session.token });
        }
    } catch (error) {
        if (error.status === 401 && session === active) {
            const reason = session.matched ? 'Игровой сеанс завершён. Откройте лобби текущей партии через аккаунт.'
                : 'Срок сеанса истёк. Войдите снова, чтобы вернуться к партии.';
            endSession(reason);
        }
        throw error;
    }
}

form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submit.disabled || active || account || !legacyAccess) return;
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
display();
request(createGamePath).then(({ status }) => {
    canCreate = status === 204;
    display();
}, () => {});

byId('sign-out').addEventListener('click', () => endSession('Вы вышли из аккаунта.'));

function showAccountMode(register) {
    registering = register;
    accountLoginMode.setAttribute('aria-pressed', String(!register));
    accountRegisterMode.setAttribute('aria-pressed', String(register));
    accountPassword.autocomplete = register ? 'new-password' : 'current-password';
    byId('account-login-hint').hidden = byId('account-password-hint').hidden = !register;
    accountSubmit.textContent = register ? 'Создать аккаунт' : 'Войти';
    feedback('');
    renderTitle();
}

accountLoginMode.addEventListener('click', () => showAccountMode(false));
accountRegisterMode.addEventListener('click', () => showAccountMode(true));
accountVisibility.addEventListener('click', () => setPasswordVisibility(accountPassword, accountVisibility, accountPassword.type === 'password'));
openLocalAccess.addEventListener('click', () => showLegacyAccess(true));
closeLocalAccess.addEventListener('click', () => showLegacyAccess(false));
accountForm.addEventListener('input', () => {
    if (message.dataset.error === 'true') feedback('');
});

accountForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (accountSubmit.disabled || active || account || legacyAccess) return;
    const login = accountForm.elements.login.value.trim();
    const password = accountPassword.value;
    if (!validAccountLogin(login) || !validAccountPassword(password)) {
        const loginValid = validAccountLogin(login);
        feedback(loginValid ? 'Введите пароль длиной от 15 до 128 символов.'
            : 'Логин должен содержать от 3 до 32 латинских букв, цифр, дефисов или символов подчёркивания.', true);
        (loginValid ? accountPassword : accountForm.elements.login).focus();
        return;
    }
    accountSubmit.disabled = accountLoginMode.disabled = accountRegisterMode.disabled = openLocalAccess.disabled = true;
    accountForm.setAttribute('aria-busy', 'true');
    accountSubmit.textContent = registering ? 'Создаём аккаунт…' : 'Входим…';
    feedback('');
    let registered = false;
    try {
        const credentials = { login, password };
        if (registering) {
            await request('/auth/register', { method: 'POST', data: credentials });
            registered = true;
        }
        const { data } = await request('/auth/login', { method: 'POST', data: credentials });
        setAccount(accountSession(login, data));
        announce(registered ? 'Аккаунт создан. Можно начать поиск соперника.' : '');
    } catch (error) {
        const explanation = {
            401: 'Проверьте логин и пароль.',
            403: 'Сервер запрещает вход по этому адресу. Для удалённого API требуется HTTPS.',
            404: 'Аккаунты и подбор не включены на сервере. Можно попробовать вход по ID партии.',
            405: 'Аккаунты и подбор не включены на сервере. Можно попробовать вход по ID партии.',
            409: 'Такой логин уже занят. Войдите или выберите другой логин.',
            429: 'Слишком много попыток. Подождите и повторите вход.',
            502: 'Сервер SpaceBattle недоступен. Повторите попытку чуть позже.'
        }[error.status];
        if (registered) showAccountMode(false);
        const detail = explanation ?? (error.name === 'TimeoutError' ? 'Сервер не ответил вовремя. Повторите попытку.' : error.message);
        feedback(registered ? `Аккаунт создан. Войдите со своим логином и паролем. ${detail}` : detail, true);
    } finally {
        if (account || registered) accountPassword.value = '';
        setPasswordVisibility(accountPassword, accountVisibility, false);
        accountSubmit.textContent = registering ? 'Создать аккаунт' : 'Войти';
        accountForm.removeAttribute('aria-busy');
        accountSubmit.disabled = accountLoginMode.disabled = accountRegisterMode.disabled = openLocalAccess.disabled = false;
    }
});
