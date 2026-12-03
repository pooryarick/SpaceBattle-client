import { RadarCamera, closestItem, displayedPosition } from './radar-model.mjs';
import { BattleEffects } from './battle-effects.mjs';
import { getBattle, getSelection, observeBattle, observeSelection, publishBattle, selectUnit } from './battle-state.mjs';
import { byId } from './shell.mjs';
import { trainingFrame, trainingPilot } from './training-field.mjs';

const canvas = byId('battle-map');
const ctx = canvas.getContext('2d');
const camera = new RadarCamera();
const effects = new BattleEffects();
const roster = byId('fleet-list');
const tone = { allied: '#56e8c4', rival: '#ffbf76', asteroid: '#91a2ba', shot: '#82b9ff' };
let width = 0, height = 0;
let previous = new Map(), frame = null, view = null;
let animation = 0, sampleAt = 0, capture = null, rosterKey = '';
let fitNeeded = false;

function resize() {
    const size = canvas.getBoundingClientRect();
    width = size.width;
    height = size.height;
    if (!width || !height) return;
    const dpi = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpi);
    canvas.height = Math.round(height * dpi);
    ctx.setTransform(dpi, 0, 0, dpi, 0, 0);
    if (fitNeeded) fit();
    else redraw();
}

function fit() {
    if (!width || !height || !frame) { fitNeeded = true; return; }
    camera.fit(frame.items, width, height);
    fitNeeded = false;
    redraw();
}

const screen = (x, y) => camera.screen(x, y, width, height);
const poster = byId('arena-message');

function color(item) {
    if (item.kind === 'Projectile') return tone.shot;
    if (item.kind === 'Meteor' || !item.owner) return tone.asteroid;
    return item.owner === view?.player ? tone.allied : tone.rival;
}

function paintSpace() {
    const gradient = ctx.createRadialGradient(width * .6, height * .35, 0, width * .6, height * .35, width * .65);
    gradient.addColorStop(0, '#112949');
    gradient.addColorStop(.62, '#0b172b');
    gradient.addColorStop(1, '#080f1d');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
    for (let index = 0; index < 155; index++) {
        const x = ((index * 73.19 + 14 - camera.x * .13) % width + width) % width;
        const y = ((index * 49.61 + 6 + camera.y * .13) % height + height) % height;
        ctx.fillStyle = index % 11 === 0 ? '#b1d4ff7d' : '#a9c7f740';
        ctx.fillRect(x, y, index % 11 === 0 ? 1.65 : 1, index % 11 === 0 ? 1.65 : 1);
    }
    const ideal = 58 / camera.scale;
    const base = 10 ** Math.floor(Math.log10(ideal));
    const unit = ([1, 2, 5, 10].find(step => step * base >= ideal) ?? 10) * base;
    const step = camera.scale * unit;
    const [originX, originY] = screen(0, 0);
    ctx.strokeStyle = '#5287c72b';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = originX % step; x <= width; x += step) { ctx.moveTo(x, 0); ctx.lineTo(x, height); }
    for (let y = originY % step; y <= height; y += step) { ctx.moveTo(0, y); ctx.lineTo(width, y); }
    ctx.stroke();
    const scale = `${Number(unit.toPrecision(3))} ед. / клетка`;
    if (byId('map-scale').textContent !== scale) byId('map-scale').textContent = scale;
}

function paintItem(item, position, selected) {
    if (!position) return;
    const [x, y] = screen(...position);
    if (x < -55 || x > width + 55 || y < -35 || y > height + 35) return;
    const shade = color(item);
    const radius = item.kind === 'Meteor' ? 10 : 14;
    ctx.save();
    ctx.translate(x, y);
    ctx.strokeStyle = shade;
    ctx.fillStyle = shade;
    ctx.lineWidth = 1.5;
    if (item.destroyed) ctx.globalAlpha = .35;
    if (selected) {
        ctx.beginPath();
        ctx.arc(0, 0, radius + 8, 0, Math.PI * 2);
        ctx.setLineDash([3, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
    }
    ctx.save();
    ctx.rotate(-(item.direction ?? 0) * Math.PI / 4);
    ctx.beginPath();
    if (item.kind === 'Projectile') {
        paintProjectile();
    } else if (item.kind === 'Meteor') {
        ctx.moveTo(0, -9); ctx.lineTo(9, -3); ctx.lineTo(6, 7); ctx.lineTo(-5, 8); ctx.lineTo(-10, -2);
        ctx.closePath(); ctx.globalAlpha *= .75; ctx.stroke();
    } else {
        ctx.moveTo(radius, 0); ctx.lineTo(-radius, -9); ctx.lineTo(-8, 0); ctx.lineTo(-radius, 9); ctx.closePath();
        ctx.fillStyle = shade + '42';
        ctx.fill(); ctx.stroke();
        if (item.kind === 'Tanker') ctx.strokeRect(-9, -5, 11, 10);
    }
    ctx.restore();
    if (item.kind !== 'Projectile' && item.kind !== 'Meteor') {
        ctx.font = '11px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(item.id.slice(0, 24), 0, 27);
    }
    ctx.restore();
}

function paintProjectile() {
    ctx.beginPath();
    ctx.moveTo(-20, 0);
    ctx.lineTo(3, 0);
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.strokeStyle = tone.shot;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(3, 0, 3, 0, Math.PI * 2);
    ctx.fillStyle = '#e9f8ff';
    ctx.fill();
}

function paintEffect(effect, reducedMotion) {
    ctx.save();
    ctx.translate(...screen(...effect.position));
    const progress = reducedMotion ? 0 : effect.fraction;
    ctx.globalAlpha = (1 - effect.fraction) * .9;
    if (effect.kind === 'impact') {
        ctx.beginPath();
        ctx.arc(0, 0, 13 + progress * 21, 0, Math.PI * 2);
        ctx.strokeStyle = tone.rival;
        ctx.lineWidth = 3;
        ctx.stroke();
    } else {
        ctx.rotate(-(effect.direction ?? 0) * Math.PI / 4);
        if (effect.kind === 'shot') ctx.translate(18 + progress * 22, 0);
        paintProjectile();
    }
    ctx.restore();
}

function paint(now) {
    animation = 0;
    if (!width || !height) return;
    paintSpace();
    if (!frame) return;
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const fraction = view.blend > 0 && !reducedMotion
        ? Math.min(1, (now - sampleAt) / view.blend) : 1;
    for (const item of frame.items) {
        if (item.kind === 'Projectile') continue;
        paintItem(item, displayedPosition(item, previous.get(item.id), fraction), item.id === getSelection());
    }
    for (const item of frame.items) {
        if (item.kind === 'Projectile') paintItem(item, displayedPosition(item, previous.get(item.id), fraction), false);
    }
    const active = effects.active(now);
    for (const effect of active) paintEffect(effect, reducedMotion);
    if (fraction < 1 || active.length) redraw();
}

function redraw() {
    if (!animation) animation = requestAnimationFrame(paint);
}

function renderRoster() {
    const units = frame?.items.filter(item => item.kind !== 'Projectile' && item.kind !== 'Meteor') ?? [];
    const key = JSON.stringify([view?.player, getSelection(), units.map(({ id, kind, owner, destroyed }) => [id, kind, owner, destroyed])]);
    if (rosterKey === key) return;
    rosterKey = key;
    byId('fleet-count').textContent = units.length ? String(units.length) : '';
    if (!units.length) {
        roster.textContent = 'Корабли появятся после начала боя.';
        return;
    }
    const list = document.createElement('div');
    list.className = 'fleet-items';
    const active = document.activeElement?.dataset?.unit;
    for (const unit of units) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = unit.id;
        button.dataset.unit = unit.id;
        button.disabled = unit.destroyed;
        button.setAttribute('aria-pressed', String(getSelection() === unit.id));
        const label = document.createElement('small');
        label.textContent = unit.destroyed ? 'Потерян' : unit.owner === view?.player ? 'Свой' : unit.owner ?? unit.kind;
        button.append(label);
        button.addEventListener('click', () => selectUnit(unit.id));
        button.addEventListener('click', event => {
            if (event.detail > 0) canvas.focus({ preventScroll: true });
        });
        list.append(button);
    }
    roster.replaceChildren(list);
    if (active) [...list.children].find(button => button.dataset.unit === active)?.focus({ preventScroll: true });
}

function placeTool(label, name, operation) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.setAttribute('aria-label', name);
    button.addEventListener('click', operation);
    byId('map-tools').append(button);
}

function zoom(multiplier, x = width / 2, y = height / 2) {
    if (!width || !height) return;
    camera.zoom(multiplier, x, y, width, height);
    redraw();
}

placeTool('−', 'Отдалить карту', () => zoom(.8));
placeTool('+', 'Приблизить карту', () => zoom(1.25));
placeTool('Флот целиком', 'Показать весь флот', fit);
new ResizeObserver(resize).observe(canvas);
canvas.addEventListener('wheel', event => {
    event.preventDefault();
    zoom(event.deltaY < 0 ? 1.12 : .89, event.offsetX, event.offsetY);
}, { passive: false });
canvas.addEventListener('pointerdown', event => {
    if (event.button !== 0 || capture) return;
    canvas.setPointerCapture(event.pointerId);
    capture = { id: event.pointerId, x: event.clientX, y: event.clientY, distance: 0 };
});
canvas.addEventListener('pointermove', event => {
    if (capture?.id !== event.pointerId) return;
    const dx = event.clientX - capture.x, dy = event.clientY - capture.y;
    capture = { id: capture.id, x: event.clientX, y: event.clientY, distance: capture.distance + Math.hypot(dx, dy) };
    if (capture.distance >= 5) { camera.pan(dx, dy); redraw(); }
});
canvas.addEventListener('pointerup', event => {
    if (capture?.id !== event.pointerId) return;
    const box = canvas.getBoundingClientRect();
    if (frame && capture.distance < 5) {
        selectUnit(closestItem(frame.items, [event.clientX - box.left, event.clientY - box.top], screen)?.id);
    }
    capture = null;
});
canvas.addEventListener('lostpointercapture', () => { capture = null; });
canvas.addEventListener('keydown', event => {
    const pan = { ArrowLeft: [30, 0], ArrowRight: [-30, 0], ArrowUp: [0, 30], ArrowDown: [0, -30] }[event.key];
    if (!pan) return;
    event.preventDefault();
    camera.pan(...pan);
    redraw();
});
const training = document.createElement('button');
training.id = 'open-training';
training.type = 'button';
training.textContent = 'Учебная карта';
byId('battle-toolbar').append(training);
training.addEventListener('click', () => {
    if (getBattle().mode === 'training') { fit(); return; }
    publishBattle({ mode: 'training', game: null, player: trainingPilot, frame: trainingFrame(), blend: 0 });
});

observeBattle(next => {
    const trainingReset = next.mode === 'training' && next.blend === 0;
    const usePrevious = !trainingReset && next.mode === view?.mode && next.game === view?.game && next.player === view?.player;
    previous = new Map((usePrevious ? frame?.items ?? [] : []).map(item => [item.id, item]));
    const initial = !frame?.items.length || !usePrevious;
    sampleAt = performance.now();
    if (!usePrevious || !next.frame) effects.reset();
    else if (next.mode === 'live' || next.mode === 'training')
        effects.observe(frame?.items ?? [], next.frame.items, sampleAt);
    frame = next.frame;
    view = next;
    poster.hidden = Boolean(frame?.items.length);
    poster.textContent = frame?.archived ? 'Бой завершён. Корабли в архиве.'
        : next.mode === 'live' ? 'Ожидание объектов партии' : 'Нет активного боя';
    byId('battle-caption').textContent = next.mode === 'training' ? 'Учебная карта · локальное упражнение'
        : next.game ? `Партия ${next.game}` : 'Тактическая карта и управление кораблями';
    if (initial && frame?.items.length) fit();
    renderRoster();
    redraw();
});
observeSelection(() => { renderRoster(); redraw(); });
window.addEventListener('play:receipt', event => {
    effects.confirmedShot(event.detail, getBattle(), performance.now());
    redraw();
});
