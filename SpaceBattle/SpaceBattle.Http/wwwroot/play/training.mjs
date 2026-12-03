import { getBattle, getSelection, observeBattle, observeSelection, publishBattle } from './battle-state.mjs';
import { byId } from './shell.mjs';
import { trainingPilot } from './training-field.mjs';
import { TrainingRange } from './training-model.mjs';

const pane = byId('training-panel');
const feedback = byId('training-feedback');
const count = byId('training-count');
let exercise, timer;

function describe() {
    if (!exercise) return;
    const supply = exercise.energy.get(getSelection());
    count.textContent = supply ? `Топливо ${supply.fuel} · БК ${supply.ammo}` : `Целей ${exercise.remaining}`;
}

function update(blend = 0) {
    publishBattle({ mode: 'training', game: null, player: trainingPilot, frame: exercise.snapshot(), blend });
    describe();
}

function start() {
    exercise = new TrainingRange();
    feedback.textContent = 'Выберите Vega-02 и стреляйте по цели справа.';
    update();
}

byId('training-reset').addEventListener('click', start);
window.addEventListener('play:training-order', event => {
    if (getBattle().mode !== 'training' || !exercise) return;
    event.preventDefault();
    feedback.textContent = exercise.command(event.detail.unit, event.detail.action, event.detail.target);
    update(125);
});
observeBattle(view => {
    pane.hidden = view.mode !== 'training';
    if (view.mode !== 'training') {
        clearInterval(timer);
        timer = exercise = null;
        return;
    }
    if (!exercise) start();
    if (timer) return;
    timer = setInterval(() => {
        if (!exercise.step()) return;
        if (exercise.remaining === 0) feedback.textContent = 'Все учебные цели поражены.';
        else if (exercise.movementNotice) feedback.textContent = exercise.movementNotice;
        update(180);
    }, 220);
});
observeSelection(describe);
if (!location.hash || location.hash === '#battle') byId('open-training').click();
