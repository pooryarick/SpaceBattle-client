import { gamePath } from './api.mjs';
import { getBattle, getSelection, observeBattle, observeSelection } from './battle-state.mjs';
import { mayCommand, orderNames, orderPayload, receiptLabels, terminalReceipt } from './order-model.mjs';
import { callGame, getSession, observeSession } from './session.mjs';
import { byId } from './shell.mjs';

const shortcuts = { KeyW: 'Movement', KeyR: 'Rotation', KeyE: 'StartMovement', KeyS: 'StopMovement', Space: 'Shooting' };
const commands = [...byId('order-actions').querySelectorAll('button[data-order]')];
const target = byId('refuel-target');
const log = byId('order-log');
const journal = [];
let targetKey = '', poller, polling = false, pollVersion = 0;

function currentUnit() { return mayCommand(getBattle(), getSelection()); }

function busy(unit, action) {
    return journal.some(order => order.unit === unit && order.action === action && !terminalReceipt(order.status));
}

function updateButtons() {
    const unit = currentUnit();
    const view = getBattle();
    const selected = view.frame?.items.find(item => item.id === getSelection());
    byId('selected-unit').textContent = selected?.id ?? '';
    byId('order-help').textContent = unit ? 'Выберите действие.'
        : view.mode !== 'live' ? 'Приказы доступны в живом бою.'
            : selected ? 'Этим объектом нельзя управлять.' : 'Выберите свой корабль на карте или в списке.';
    if (!unit && view.mode === 'training') byId('order-help').textContent = 'Выберите учебный корабль.';
    for (const button of commands) {
        const action = button.dataset.order;
        button.disabled = !unit || (action === 'Shooting' && unit.kind !== 'Ship') || busy(unit.id, action);
    }
    byId('refuel-controls').hidden = unit?.kind !== 'Tanker';
    const targets = unit?.kind === 'Tanker' ? view.frame.items.filter(item =>
        item.id !== unit.id && item.kind === 'Ship' && item.owner === unit.owner && !item.destroyed) : [];
    const key = JSON.stringify(targets.map(item => item.id));
    if (targetKey !== key) {
        targetKey = key;
        const previous = target.value;
        target.replaceChildren(...targets.map(item => new Option(item.id, item.id)));
        if (targets.some(item => item.id === previous)) target.value = previous;
    }
    byId('refuel').disabled = !unit || !targets.length || busy(unit.id, 'Refuel');
}

function drawLog() {
    log.replaceChildren(...journal.slice(0, 18).map(order => {
        const row = document.createElement('li');
        row.dataset.status = order.status;
        const label = document.createElement('strong');
        label.textContent = `${orderNames[order.action]} · ${order.unit}`;
        const info = document.createElement('small');
        info.textContent = [receiptLabels[order.status], order.reason].filter(Boolean).join(' · ');
        row.append(label, info);
        return row;
    }));
    updateButtons();
}

function mark(order, status, reason = '') {
    if (order.status === status && order.reason === reason) return;
    order.status = status;
    order.reason = reason;
    drawLog();
    if (terminalReceipt(status)) window.dispatchEvent(new CustomEvent('play:receipt', { detail: { ...order } }));
}

function schedule(delay = 350) {
    if (polling || !journal.some(order => order.id && !terminalReceipt(order.status))) return;
    clearTimeout(poller);
    poller = setTimeout(refreshReceipts, delay);
}

async function refreshReceipts() {
    const session = getSession();
    if (!session) return;
    polling = true;
    const version = pollVersion;
    const now = Date.now();
    const ready = journal.filter(order => order.id && !terminalReceipt(order.status))
        .sort((a, b) => a.next - b.next).slice(0, 5);
    try {
        await Promise.all(ready.filter(order => order.next <= now).map(async order => {
            if (now - order.at > 60_000) { mark(order, 'Expired'); return; }
            try {
                const { data } = await callGame(gamePath(session.game) + '/orders/' + encodeURIComponent(order.id));
                if (version !== pollVersion) return;
                order.next = Date.now() + 500;
                if (data?.status && Object.hasOwn(receiptLabels, data.status)) mark(order, data.status, data.reason ?? '');
            } catch (error) {
                if (version !== pollVersion) return;
                order.next = Date.now() + Math.min(15_000, (error.retryAfter ?? 1) * 1000);
                if (error.status === 404 && now - order.at > 3500) mark(order, 'Expired');
            }
        }));
    } finally {
        polling = false;
        schedule(450);
    }
}

async function send(action, to) {
    if (window.dispatchEvent(new CustomEvent('play:training-order', { cancelable: true,
        detail: { action, target: to, unit: getSelection() } })) === false) return;
    const session = getSession();
    const unit = currentUnit();
    if (!unit || !session || busy(unit.id, action) || (action === 'Shooting' && unit.kind !== 'Ship')
        || (action === 'Refuel' && (unit.kind !== 'Tanker' || !to))) return;
    const order = {
        game: session.game, player: session.player, unit: unit.id, action, status: 'Sending', next: 0, at: Date.now(),
        origin: action === 'Shooting' ? { position: unit.position, direction: unit.direction } : null
    };
    while (journal.length >= 60) {
        const removable = journal.findLastIndex(value => terminalReceipt(value.status));
        if (removable < 0) return;
        journal.splice(removable, 1);
    }
    journal.unshift(order);
    drawLog();
    try {
        const { data } = await callGame('/messages', { method: 'POST', data: orderPayload(session.game, unit.id, action, to) });
        if (session !== getSession()) return;
        order.id = data?.orderId ?? null;
        mark(order, order.id ? 'Queued' : 'Accepted');
        schedule();
    } catch (error) {
        if (session === getSession()) mark(order, 'Failed', error.status ? error.message : 'Ответ сервера потерян.');
    }
}

for (const button of commands) button.addEventListener('click', () => send(button.dataset.order));
byId('refuel').addEventListener('click', () => send('Refuel', target.value));
document.addEventListener('keydown', event => {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented
        || byId('battle').hidden || event.target?.closest?.('button, input, textarea, select, a, [contenteditable]')) return;
    const action = shortcuts[event.code];
    if (!action || !currentUnit()) return;
    event.preventDefault();
    send(action);
});
observeBattle(updateButtons);
observeSelection(updateButtons);
observeSession(() => {
    pollVersion++;
    clearTimeout(poller);
    journal.length = 0;
    drawLog();
});
