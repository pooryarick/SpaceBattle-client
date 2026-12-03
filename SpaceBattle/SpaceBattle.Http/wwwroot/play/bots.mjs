import { ApiError, createApi, gamePath } from './api.mjs';
import { observeBattle, getBattle } from './battle-state.mjs';
import { botResult, sourceBytes, starterPrograms } from './bot-model.mjs';
import { receiptLabels, terminalReceipt } from './order-model.mjs';
import { callGame, getSession, observeSession } from './session.mjs';
import { byId } from './shell.mjs';

const endpoint = createApi();
const language = byId('bot-language');
const source = byId('bot-source');
const info = byId('bot-feedback');
const notes = byId('bot-history');
const drafts = new Map();
let uploaded = null;
let currentLanguage = '';
let languagesLoaded = false;
let loading = false;
let action = null;

function message(text, error = false) {
    info.dataset.error = String(error);
    info.textContent = text;
}

function controls() {
    const session = getSession();
    const view = getBattle();
    const available = Boolean(session && currentLanguage && source.value.trim() && !action);
    byId('bot-upload').disabled = !available;
    byId('bot-run').disabled = !available || view.mode !== 'live' || view.game !== session?.game
        || !view.frame?.progress?.hasStarted || Boolean(view.frame.progress.isFinished);
    byId('bot-context').textContent = session ? `Пилот ${session.player} · партия ${session.game}` : 'Войдите, чтобы отправить программу на сервер.';
    byId('bot-size').textContent = sourceBytes(source.value).toLocaleString('ru-RU') + ' Б';
}

function note(text, code) {
    const row = document.createElement('li');
    row.dataset.status = code;
    row.textContent = text;
    notes.prepend(row);
    if (notes.children.length > 20) notes.lastElementChild.remove();
}

function restoreDraft(next) {
    if (currentLanguage) drafts.set(currentLanguage, source.value);
    currentLanguage = next;
    source.value = drafts.get(next) ?? (Object.hasOwn(starterPrograms, next) ? starterPrograms[next] : '');
    controls();
}

async function fetchLanguages() {
    if (languagesLoaded || loading) return;
    loading = true;
    try {
        const { data } = await endpoint('/programs/languages', { signal: AbortSignal.timeout(8000) });
        const available = Array.isArray(data) ? data.filter(value => typeof value === 'string' && value) : [];
        language.replaceChildren(...available.map(value => new Option(value, value)));
        language.disabled = !available.length;
        languagesLoaded = true;
        if (available.length) restoreDraft(language.value);
        else message('На сервере не включены языки программ.');
    } catch (error) {
        message(error.message, true);
    } finally {
        loading = false;
    }
}

async function uploadProgram(session, dialect, program, signal) {
    if (uploaded?.session === session && uploaded.language === dialect && uploaded.source === program) return;
    const id = encodeURIComponent(dialect);
    await callGame('/players/me/program/' + id, { method: 'PUT', text: program, signal });
    if (getSession() === session) uploaded = { session, language: dialect, source: program };
}

async function readReceipt(session, id, signal) {
    const path = gamePath(session.game) + '/orders/' + encodeURIComponent(id);
    for (let attempt = 0; attempt < 25 && getSession() === session && !signal.aborted; attempt++) {
        try {
            const { data } = await callGame(path, { signal });
            if (terminalReceipt(data?.status)) {
                note([receiptLabels[data.status], data.reason].filter(Boolean).join(' · '), data.status);
                return;
            }
        } catch (error) {
            if (error.status === 401 || error.status === 403) return;
        }
        await new Promise(resolve => setTimeout(resolve, 500));
    }
    if (getSession() === session) note('Квитанция не успела обновиться.', 'Expired');
}

async function execute(run) {
    const session = getSession();
    if (!session || action || !currentLanguage || !source.value.trim()) return;
    const requested = new AbortController();
    const signal = AbortSignal.any([requested.signal, AbortSignal.timeout(run ? 42_000 : 10_000)]);
    action = requested;
    controls();
    message(run ? 'Сервер выполняет ход…' : 'Загрузка…');
    try {
        if (run) uploaded = null;
        await uploadProgram(session, currentLanguage, source.value, signal);
        if (getSession() !== session) return;
        if (!run) { message('Программа загружена.'); return; }
        const response = await callGame(gamePath(session.game) + '/program/run', { method: 'POST', signal });
        if (getSession() !== session) return;
        const result = botResult(response);
        message(result.text);
        note(result.text, result.code);
        if (result.order) await readReceipt(session, result.order, signal);
    } catch (error) {
        if (getSession() !== session) return;
        const hint = error instanceof ApiError && error.status === 503
            ? 'Среда исполнения занята или недоступна. Проверьте Docker на сервере.' : error.message;
        message(hint, true);
        note(hint, 'Failed');
    } finally {
        if (action === requested) action = null;
        controls();
    }
}

language.addEventListener('change', () => restoreDraft(language.value));
source.addEventListener('input', controls);
byId('bot-form').addEventListener('submit', event => { event.preventDefault(); execute(false); });
byId('bot-run').addEventListener('click', () => execute(true));
observeSession(() => {
    action?.abort();
    action = uploaded = null;
    notes.replaceChildren();
    if (getSession()) message('');
    controls();
});
observeBattle(controls);
document.addEventListener('play:navigation', event => { if (event.detail === 'bots') fetchLanguages(); });
if (location.hash === '#bots') fetchLanguages();
