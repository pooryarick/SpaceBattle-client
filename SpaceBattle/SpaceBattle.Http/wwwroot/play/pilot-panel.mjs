import { getBattle, getSelection, observeBattle, observeSelection } from './battle-state.mjs';
import { fleetSummary, invitation, targetLabel } from './pilot-model.mjs';
import { observeSession } from './session.mjs';
import { byId } from './shell.mjs';

const modes = { live: 'Сетевой бой', training: 'Полигон', replay: 'Повтор' };
const gameInput = byId('sign-in').elements.game;
const requested = new URL(location.href).searchParams.get('game');
if (requested && requested.length <= gameInput.maxLength) gameInput.value = requested;

function setText(id, text) {
    const element = byId(id);
    if (element.textContent !== text) element.textContent = text;
}

function render() {
    const view = getBattle();
    byId('pilot-strip').hidden = !view.frame;
    if (!view.frame) return;
    const ships = fleetSummary(view.frame.items, view.player);
    setText('pilot-mode', modes[view.mode] ?? '');
    setText('pilot-allied', String(ships.own));
    setText('pilot-enemy', String(ships.rival));
    setText('pilot-target', targetLabel(view.frame.items.find(item => item.id === getSelection())));
}

byId('invite-copy').addEventListener('click', async () => {
    const field = byId('invite-url');
    try {
        await navigator.clipboard.writeText(field.value);
        setText('invite-feedback', 'Ссылка скопирована.');
    } catch {
        field.select();
        setText('invite-feedback', 'Ссылка выделена для копирования.');
    }
});
observeSession(session => {
    byId('invite').hidden = !session;
    byId('invite-url').value = session ? invitation(location.href, session.game) : '';
    setText('invite-feedback', '');
});
observeBattle(render);
observeSelection(render);
