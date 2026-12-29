import { getBattle, getSelection, observeBattle, observeSelection } from './battle-state.mjs';
import { fleetSummary, invitation, targetLabel } from './pilot-model.mjs';
import { observeSession } from './session.mjs';
import { byId } from './shell.mjs';

function setText(id, text) {
    const element = byId(id);
    if (element.textContent !== text) element.textContent = text;
}

function render() {
    const view = getBattle();
    byId('pilot-strip').hidden = !view.frame;
    if (!view.frame) return;
    const ships = fleetSummary(view.frame.items, view.player);
    setText('pilot-allied', String(ships.own));
    setText('pilot-enemy', String(ships.rival));
    setText('pilot-target', targetLabel(view.frame.items.find(item => item.id === getSelection())));
}

byId('invite-copy').addEventListener('click', async () => {
    const field = byId('invite-url');
    const url = field.value;
    try {
        await navigator.clipboard.writeText(url);
        if (field.value === url) setText('invite-feedback', 'Ссылка скопирована.');
    } catch {
        if (field.value === url) {
            field.focus();
            field.select();
            setText('invite-feedback', 'Ссылка выделена для копирования.');
        }
    }
});
observeSession(session => {
    const canInvite = session && !session.matched;
    byId('invite').hidden = !canInvite;
    byId('invite-url').value = canInvite ? invitation(location.href, session.game) : '';
    setText('invite-feedback', '');
});
observeBattle(render);
observeSelection(render);
