import { transferTargets } from './transfer-targets.mjs';

const form = document.getElementById('transfer-form');
const connect = document.getElementById('transfer-connect');
const game = form.elements.gameId;
const destination = form.elements.destination;
const scope = form.elements.scope;
const submit = document.getElementById('transfer-submit');
const refresh = document.getElementById('transfer-refresh');
const hint = document.getElementById('transfer-hint');
const feedback = document.getElementById('transfer-feedback');
const targetHint = document.getElementById('transfer-target-hint');
let destinations = [];
let targets = [];
let operatorToken = '';
let loading = false;
let transferring = false;

function render() {
    const busy = loading || transferring;
    game.disabled = busy || game.options.length < 2;
    destination.disabled = busy || destination.options.length < 2;
    scope.disabled = busy || !destinations.length;
    submit.disabled = busy || !game.value || !destination.value;
    refresh.disabled = busy;
    connect.querySelector('button').disabled = busy;
    connect.elements.token.disabled = busy;
}

function show(message, error = false) {
    feedback.textContent = message;
    feedback.classList.toggle('lab-error', error);
    feedback.hidden = !message;
}

function populate(select, label, values) {
    const previous = select.value;
    select.replaceChildren(new Option(label, ''), ...values.map(value => new Option(value, value)));
    if (values.includes(previous)) select.value = previous;
}

function updateDestinations() {
    const visible = transferTargets(destinations, targets, scope.value);
    populate(destination, 'Выберите сервер', visible);
    targetHint.textContent = scope.value === 'network' && !visible.length
        ? 'Нет сетевых получателей. Настройте HTTPS-адрес устройства в ServerTransfer:Peers.'
        : scope.value === 'local' && !visible.length ? 'Локальные получатели не настроены.' : '';
    submit.textContent = scope.value === 'network' ? 'Перенести на устройство' : 'Перенести партию';
    render();
}

async function load() {
    if (loading || transferring) return;
    loading = true;
    render();
    try {
        const response = await fetch('/operations/transfers', {
            headers: { Authorization: 'Bearer ' + operatorToken }, cache: 'no-store'
        });
        if (response.status === 401) throw new Error('Сервер отклонил токен оператора. Проверьте его и попробуйте снова.');
        if (response.status === 404) throw new Error('На исходном сервере не включён API переноса.');
        if (!response.ok) throw new Error('Сервер не вернул список партий и получателей.');
        const catalog = await response.json();
        destinations = catalog.destinations;
        targets = catalog.targets ?? [];
        populate(game, 'Выберите партию', catalog.games);
        updateDestinations();
        const missing = [];
        if (!catalog.games.length) missing.push('На этом сервере нет запущенных партий.');
        if (!destinations.length) missing.push('Добавьте сервер назначения в ServerTransfer:Peers.');
        hint.textContent = missing.join(' ');
        form.hidden = false;
    } catch (error) {
        form.hidden = true;
        hint.textContent = error instanceof TypeError ? 'Связь с исходным сервером прервана.' : error.message;
    } finally {
        loading = false;
        render();
    }
}

connect.addEventListener('submit', event => {
    event.preventDefault();
    if (loading || transferring) return;
    operatorToken = connect.elements.token.value.trim();
    if (!operatorToken) return;
    connect.elements.token.value = '';
    show('');
    load();
});
form.addEventListener('change', render);
scope.addEventListener('change', updateDestinations);
refresh.addEventListener('click', load);
form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submit.disabled) return;
    const request = { gameId: game.value, destination: destination.value };
    transferring = true;
    show('Ждём подтверждения от сервера назначения…');
    render();
    try {
        const response = await fetch('/operations/transfers', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + operatorToken },
            body: JSON.stringify(request)
        });
        if (response.status !== 204) {
            show(transferError(response.status), true);
            return;
        }
        show(`Партия «${request.gameId}» перенесена на сервер «${request.destination}».`);
    } catch {
        show(transferError(502), true);
    } finally {
        transferring = false;
        await load();
    }
});

function transferError(status) {
    const errors = {
        401: 'Сервер отклонил токен оператора.',
        403: 'Операция запрещена исходным сервером или получателем.',
        404: 'Партия, сервер назначения или API переноса недоступны.',
        409: 'Партия уже переносится, завершилась или уже есть на сервере назначения.',
        502: 'Сервер назначения не подтвердил перенос. Проверьте состояние партии перед повтором.',
        503: 'Один из серверов занят. Проверьте состояние партии перед повтором.'
    };
    return errors[status] ?? `Ошибка переноса. Сервер вернул HTTP ${status}.`;
}
