import { createApi } from './api.mjs';
import { sourceBytes, starterPrograms } from './bot-model.mjs';
import { callGame, getSession, observeSession } from './session.mjs';
import { byId } from './shell.mjs';

const request = createApi();
const language = byId('bot-language');
const source = byId('bot-source');
const feedback = byId('bot-feedback');
const drafts = new Map();
let activeLanguage = '';
let savedLanguage = null;
let loadingLanguages = false;
let upload;

function message(text, error = false) {
    feedback.dataset.error = String(error);
    feedback.textContent = text;
}

function render() {
    byId('bot-upload').disabled = !getSession() || !activeLanguage || !source.value.trim() || Boolean(upload);
    byId('bot-lobby').hidden = !savedLanguage;
    byId('bot-context').textContent = savedLanguage
        ? `На сервере загружена программа ${savedLanguage}. Она будет использована при запуске боя.`
        : 'Загрузите программу своего пилота, чтобы подготовиться к бою.';
    byId('bot-size').textContent = sourceBytes(source.value).toLocaleString('ru-RU') + ' Б';
}

function selectLanguage(next) {
    if (activeLanguage) drafts.set(activeLanguage, source.value);
    activeLanguage = next;
    source.value = drafts.get(next) ?? starterPrograms[next] ?? '';
    render();
}

async function loadLanguages() {
    if (language.options.length || loadingLanguages) return;
    loadingLanguages = true;
    try {
        const { data } = await request('/programs/languages', { signal: AbortSignal.timeout(8000) });
        const available = Array.isArray(data) ? data.filter(value => typeof value === 'string') : [];
        language.replaceChildren(...available.map(value => new Option(value, value)));
        language.disabled = !available.length;
        if (available.length) selectLanguage(language.value);
        else message('На сервере не включены языки программ.', true);
    } catch (error) {
        message(error.message, true);
    } finally { loadingLanguages = false; }
}

async function loadSaved(session) {
    try {
        const { data } = await callGame('/players/me/program');
        if (getSession() === session && !upload) {
            savedLanguage = data?.language ?? null;
            render();
        }
    } catch (error) {
        if (getSession() === session) message(error.message, true);
    }
}

byId('bot-form').addEventListener('submit', async event => {
    event.preventDefault();
    const session = getSession();
    if (!session || byId('bot-upload').disabled) return;
    const saved = activeLanguage;
    const controller = new AbortController();
    upload = controller;
    render();
    message('Загружаем программу…');
    try {
        await callGame('/players/me/program/' + encodeURIComponent(saved), {
            method: 'PUT', text: source.value, signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)])
        });
        if (getSession() !== session) return;
        savedLanguage = saved;
        message('Программа загружена.');
    } catch (error) {
        if (getSession() === session) message(error.message, true);
    } finally {
        if (upload === controller) upload = undefined;
        render();
    }
});

language.addEventListener('change', () => selectLanguage(language.value));
source.addEventListener('input', render);
observeSession(session => {
    upload?.abort();
    upload = undefined;
    savedLanguage = null;
    message('');
    render();
    if (session) loadSaved(session);
});
document.addEventListener('play:navigation', event => { if (event.detail === 'bots') loadLanguages(); });
