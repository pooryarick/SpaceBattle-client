import { queuePath, queuePollInterval, queueRenewInterval, readQueueStatus } from './matchmaking-api.mjs';
import { callAccount, clearMatchedGame, enterMatchedGame, getAccount, observeAccount, signOutAccount } from './session.mjs';
import { announce, byId } from './shell.mjs';

const join = byId('queue-join');
const leave = byId('queue-leave');
const resume = byId('queue-resume');
const next = byId('queue-next');
const retry = byId('queue-retry');
const signOut = byId('account-sign-out');
const status = byId('queue-status');
const feedback = byId('queue-feedback');

let match = null;
let pending;
let pollTimer;
let renewAt = 0;
let pollDelay = queuePollInterval;

function message(text, error = false) {
    feedback.textContent = text;
    feedback.dataset.error = String(error);
}

function render() {
    const state = match?.status;
    const text = {
        idle: 'Начните поиск, чтобы сыграть дуэль с другим пилотом.',
        waiting: 'Ищем соперника. Поиск продолжается, пока открыта эта вкладка.',
        matched: `Соперник найден · ${match?.opponentId}`
    }[state] ?? (pending ? 'Проверяем статус подбора…' : 'Статус подбора недоступен.');
    if (status.textContent !== text) status.textContent = text;
    join.hidden = state !== 'idle';
    leave.hidden = state !== 'waiting';
    resume.hidden = next.hidden = state !== 'matched';
    retry.hidden = Boolean(state) || Boolean(pending);
    for (const button of [join, leave, resume, next, retry, signOut]) button.disabled = Boolean(pending);
}

function errorText(error) {
    return {
        403: 'Сервер запрещает подбор по этому адресу.',
        404: 'Подбор соперников не включён на сервере.',
        409: 'Сервер не смог создать лобби. Попробуйте снова.',
        429: 'Слишком много запросов. Повторите попытку чуть позже.',
        502: 'Нет связи с сервером SpaceBattle.',
        503: 'Сервер занят. Повторите попытку чуть позже.'
    }[error.status] ?? (error.name === 'TimeoutError' ? 'Сервер не ответил вовремя.' : error.message);
}

async function run(action, progress = '') {
    const account = getAccount();
    if (!account || pending) return;
    clearTimeout(pollTimer);
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]);
    const current = () => controller === pending && account === getAccount();
    pending = controller;
    if (progress) message(progress);
    render();
    try {
        await action(async (method = 'GET') => {
            const { data } = await callAccount(queuePath, { method, signal });
            if (!current()) throw new DOMException('Queue request is no longer active.', 'AbortError');
            return method === 'DELETE' ? null : readQueueStatus(data, account.player);
        });
        if (current()) pollDelay = queuePollInterval;
    } catch (error) {
        if (current()) {
            message(errorText(error), true);
            pollDelay = Math.min(20_000, Math.max(pollDelay * 2, (error.retryAfter ?? 0) * 1000));
        }
    } finally {
        if (current()) {
            pending = null;
            render();
            if (match?.status === 'waiting') pollTimer = setTimeout(poll, pollDelay);
        }
    }
}

function showStatus(result, { open = false, renewed = false } = {}) {
    const previous = match?.status;
    match = result;
    if (result.status === 'waiting' && (previous !== 'waiting' || renewed))
        renewAt = Date.now() + queueRenewInterval;
    message(result.status === 'idle' && previous === 'waiting' ? 'Поиск истёк. Его можно начать снова.' : '');
    if (result.status === 'matched' && open) {
        if (['', '#login'].includes(location.hash)) enterMatchedGame(result);
        else announce('Соперник найден. Откройте лобби через раздел «Аккаунт».');
    }
}

function checkQueue() {
    return run(async request => { showStatus(await request()); });
}

function poll() {
    return run(async request => {
        const result = await request();
        if (result.status === 'waiting' && Date.now() >= renewAt)
            showStatus(await request('POST'), { open: true, renewed: true });
        else showStatus(result, { open: true });
    });
}

join.addEventListener('click', () => run(async request => {
    showStatus(await request('POST'), { open: true });
}, 'Запускаем поиск…'));

leave.addEventListener('click', () => run(async request => {
    await request('DELETE');
    match = { status: 'idle' };
    message('Поиск отменён.');
}, 'Отменяем поиск…'));

resume.addEventListener('click', () => run(async request => {
    showStatus(await request(), { open: true });
}, 'Открываем лобби…'));

next.addEventListener('click', () => run(async request => {
    await request('DELETE');
    match = { status: 'idle' };
    clearMatchedGame();
    showStatus(await request('POST'), { open: true });
}, 'Запускаем новый поиск…'));

retry.addEventListener('click', checkQueue);
signOut.addEventListener('click', async () => {
    const account = getAccount();
    if (!account || pending || signOut.disabled) return;
    if (match?.status === 'waiting') {
        // Wait for the cancellation before discarding the account token.
        await run(async request => { await request('DELETE'); }, 'Отменяем поиск…');
    }
    if (account === getAccount()) signOutAccount();
});

observeAccount(account => {
    clearTimeout(pollTimer);
    pending?.abort();
    pending = null;
    match = null;
    pollDelay = queuePollInterval;
    message('');
    render();
    if (account) checkQueue();
});
