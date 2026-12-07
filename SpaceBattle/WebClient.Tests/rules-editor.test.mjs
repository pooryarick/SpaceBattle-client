import assert from 'node:assert/strict';
import test from 'node:test';
import { createRulesEditor } from '../SpaceBattle.Http/wwwroot/play/rules-editor.mjs';
import { parseRulesDraft, standardPackages, standardRules } from '../SpaceBattle.Http/wwwroot/play/rules-draft.mjs';
import { startingRules } from '../SpaceBattle.Http/wwwroot/play/lobby-rules.mjs';

class Element extends EventTarget {
    value = '';
    textContent = '';
    dataset = {};
    children = [];
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    setAttribute(name, value) { this[name] = value; }
    fire(type = 'click') { this.dispatchEvent(new Event(type)); }
}

function setup(request) {
    const elements = new Map();
    const root = {
        getElementById(id) {
            if (!elements.has(id)) elements.set(id, new Element());
            return elements.get(id);
        },
        createElement: () => new Element()
    };
    const el = name => root.getElementById('lobby-' + name);
    el('fleet-preset').value = 'duel';
    const editor = createRulesEditor({
        root, request, template: (preset = el('fleet-preset').value) => startingRules('p1', 'p2', preset)
    });
    return { editor, el };
}

const settle = () => new Promise(resolve => setImmediate(resolve));
const descendants = function* (node) {
    yield node;
    for (const child of node.children) yield* descendants(child);
};
const field = (el, ...path) => Array.from(descendants(el('rule-fields')))
    .find(node => node.dataset.rulePath === JSON.stringify(path));
const integer = (label, extra) => ({ type: 'integer', label, ...extra });
const object = (label, fields) => ({ type: 'object', label, fields });

function edit(el, value, ...path) {
    const control = field(el, ...path);
    control.value = value;
    control.fire(control.type ? 'input' : 'change');
    return control;
}

test('pasting older battle rules adds the available playback package before proposing', async () => {
    const old = {
        plugins: ['battle-v1', 'battle-presentation-v1', 'custom-v1'],
        parameters: { 'Shooting.Projectile': { speed: 1, damage: 1 } },
        availableActions: null
    };
    const { editor, el } = setup(async () => ({ data: { plugins: [...old.plugins, 'battle-replay-v1'] } }));
    editor.setContext({ session: { game: 'duel' } });
    el('json-mode').checked = true;
    el('json-mode').fire('change');
    el('json').value = JSON.stringify(old);
    el('json').fire('input');
    const sent = await editor.prepareProposal();
    assert.deepEqual(sent.plugins, [...old.plugins, 'battle-replay-v1']);
    assert.deepEqual(sent.parameters, old.parameters);
    assert.equal(Object.hasOwn(sent, 'availableActions'), false);
    assert.deepEqual(JSON.parse(el('json').value), sent);
});

test('checking a catalog plugin changes the draft and keeps the configured parameters and action steps', async () => {
    const { editor, el } = setup(async path => {
        if (path === '/rule-library') return { data: { plugins: ['movement-v1', 'meteors-v1'] } };
        return { data: { rules: [] } };
    });
    editor.setContext({ session: { game: 'duel' } });
    el('json-mode').checked = true;
    el('json-mode').fire('change');
    await settle();
    const parameters = { rounds: 3, 'Battle.Meteors': { intervalRounds: 2, speed: 5, maxActive: 4 } };
    el('json').value = JSON.stringify({ actions: { Move: ['Step'] }, parameters, plugins: ['movement-v1'] });
    el('json').fire('input');
    const [movement, meteor] = el('packages').children.map(label => label.children[0]);
    assert.equal(movement.checked, true);
    assert.equal(meteor.checked, false);
    meteor.checked = true;
    meteor.fire('change');
    assert.deepEqual(editor.read(), { actions: { Move: ['Step'] }, parameters,
        plugins: ['movement-v1', 'meteors-v1'] });
    meteor.checked = false;
    meteor.fire('change');
    assert.deepEqual(editor.read().parameters, parameters);
});

test('an invalid draft pauses the plugin controls without overwriting the text', async () => {
    const { editor, el } = setup(async path => ({ data: path === '/rule-library' ? { plugins: ['movement-v1'] }
        : { rules: [{ name: 'Ship.Speed', schema: integer('Скорость') }] } }));
    editor.setContext({ session: { game: 'duel' } });
    el('json-mode').checked = true;
    el('json-mode').fire('change');
    await settle();
    el('json').value = '{"plugins":["movement-v1"]}';
    el('json').fire('input');
    await settle();
    el('json').value = '{"plugins":';
    el('json').fire('input');
    assert.equal(el('packages').children[0].children[0].disabled, true);
    assert.equal(el('fleet-preset').disabled, true);
    assert.equal(field(el, 'Ship.Speed').disabled, true);
    el('json-format').fire();
    assert.equal(el('json').value, '{"plugins":');
    assert.match(el('json-feedback').textContent, /синтаксис JSON/);
    assert.throws(() => editor.read(), /синтаксис JSON/);
});

test('form settings update the draft and preserve manual values when editing other fields', async () => {
    const { editor, el } = setup(async (path, options) => {
        if (path === '/rule-library') return { data: { plugins: [...standardPackages, 'meteors-v1'] } };
        assert.equal(path, '/rule-library/describe');
        assert.equal(options.method, 'POST');
        return { data: { rules: [
            { name: 'Plugin.New', schema: object('Новое правило', {
                enable: { type: 'boolean', label: 'Включить', defaultValue: false },
                count: integer('Число', { minimum: 0, maximum: 8, defaultValue: 0 }),
                title: { type: 'string', label: 'Название' },
                mode: { type: 'enum', label: 'Режим', choices: [{ value: 'fast', label: 'Быстро' }, { value: 'slow', label: 'Медленно' }] },
                raw: { type: 'array', label: 'Массив' }
            }) },
            { name: 'Fleet.Starting', schema: object('Стартовый флот', {
                initial: object('Начальные свойства', { fighter: object('fighter', { Health: integer('Здоровье', { defaultValue: 1 }) }) })
            }) },
            { name: 'Battle.Limits', defaults: { battleRounds: 60, projectileRounds: 4 }, schema: object('Лимиты', {
                battleRounds: integer('Длительность', { unit: 'раундов' }), projectileRounds: integer('Снаряд', { unit: 'раундов' })
            }) }
        ] } };
    });
    editor.setContext({ session: { game: 'duel' } });
    el('json-mode').checked = true;
    el('json-mode').fire('change');
    await settle();
    assert.deepEqual(editor.read().plugins, standardPackages);
    assert.equal(field(el, 'Plugin.New', 'enable').children[0].textContent, 'По умолчанию · Нет');
    assert.equal(field(el, 'Plugin.New', 'count').placeholder, '0');
    assert.equal(field(el, 'Plugin.New', 'count').min, '0');
    assert.equal(field(el, 'Plugin.New', 'count').max, '8');
    assert.equal(field(el, 'Fleet.Starting', 'initial', 'fighter', 'Health').placeholder, '1');
    assert.equal(field(el, 'Battle.Limits', 'projectileRounds').placeholder, '4');
    assert.equal(Object.hasOwn(editor.read().parameters, 'Plugin.New'), false);

    edit(el, '1', 'Plugin.New', 'enable');
    edit(el, '0', 'Plugin.New', 'count');
    edit(el, '0', 'Plugin.New', 'mode');
    edit(el, '', 'Plugin.New', 'title');
    edit(el, '3', 'Fleet.Starting', 'initial', 'fighter', 'Health');
    edit(el, '120', 'Battle.Limits', 'battleRounds');
    const draft = editor.read();
    assert.deepEqual(draft.parameters['Plugin.New'], { enable: false, count: 0, mode: 'fast', title: '' });
    assert.deepEqual(draft.parameters['Fleet.Starting'].initial, { fighter: { Health: 3 } });
    assert.deepEqual(draft.parameters['Battle.Limits'], { battleRounds: 120 });
    assert.equal(Object.hasOwn(draft, 'availableActions'), false);

    draft.parameters['Plugin.New'] = { enable: null, count: 7, mode: 'slow', raw: [1, 2] };
    draft.parameters.Extension = { mode: 'custom', enabled: false };
    el('json').value = JSON.stringify(draft);
    el('json').fire('input');
    assert.equal(field(el, 'Plugin.New', 'count').value, '7');
    assert.equal(field(el, 'Plugin.New', 'mode').value, '1');
    assert.equal(field(el, 'Plugin.New', 'enable').value, '');
    edit(el, '3', 'Plugin.New', 'count');
    el('fleet-preset').value = 'escort';
    el('fleet-preset').fire('change');
    assert.deepEqual(editor.read().parameters['Plugin.New'], { enable: null, count: 3, mode: 'slow', raw: [1, 2] });
    assert.deepEqual(editor.read().parameters['Fleet.Starting'].fleets.p2, ['fighter', 'fighter', 'tanker']);
    assert.deepEqual(editor.read().parameters.Extension, { mode: 'custom', enabled: false });
    edit(el, '', 'Battle.Limits', 'battleRounds');
    assert.equal(Object.hasOwn(editor.read().parameters, 'Battle.Limits'), false);
});

test('failed and late schemas leave the text intact across package and party changes', async () => {
    const pending = [];
    const { editor, el } = setup(async (path, options) => {
        if (path === '/rule-library') return { data: { plugins: ['first', 'second'] } };
        return new Promise((resolve, reject) => pending.push({ resolve, reject, signal: options.signal }));
    });
    editor.setContext({ session: { game: 'one', player: 'p1' } });
    el('json-mode').checked = true;
    el('json-mode').fire('change');
    const first = '{"plugins":["first"],"parameters":{"Other":null}}';
    const second = '{"plugins":["second"],"parameters":{"Other":null}}';
    for (const draft of [first, second]) {
        el('json').value = draft;
        el('json').fire('input');
    }
    assert.equal(pending[0].signal.aborted, true);
    pending[1].reject(new Error('HTTP 404'));
    pending[0].resolve({ data: { rules: [{ name: 'Stale', schema: integer('Устаревшее поле') }] } });
    await settle();
    assert.equal(el('json').value, second);
    assert.equal(field(el, 'Stale'), undefined);
    assert.match(el('schema-status').textContent, /можно править в JSON/);
    assert.deepEqual(await editor.prepareProposal(), JSON.parse(second));

    el('json').value = first;
    el('json').fire('input');
    editor.setContext({ session: { game: 'two', player: 'p1' } });
    assert.equal(pending[2].signal.aborted, true);
    pending[2].resolve({ data: { rules: [{ name: 'Stale', schema: integer('Старая партия') }] } });
    await settle();
    assert.equal(el('json').value, '');
    assert.equal(field(el, 'Stale'), undefined);
    editor.setContext({ session: { game: 'one', player: 'p1' } });
    assert.equal(editor.active, true);
    assert.equal(el('json').value, first);
    pending[3].resolve({ data: { rules: [] } });
});

test('the current revision can be copied and a delayed catalog does not leak to a different game', async () => {
    let reply;
    let signal;
    const { editor, el } = setup((_, options) => {
        signal = options.signal;
        return new Promise(resolve => { reply = resolve; });
    });
    const session = { game: 'first' };
    const current = { rules: { actions: {}, plugins: ['first-only'], availableActions: null, parameters: {} } };
    editor.setContext({ session, current });
    el('json-mode').checked = true;
    el('json-mode').fire('change');
    assert.deepEqual(editor.read(), { actions: {}, plugins: ['first-only'], parameters: {} });
    el('json').value = '{}';
    el('json-current').fire();
    assert.deepEqual(editor.read().plugins, ['first-only']);
    editor.setContext({ session: { game: 'second' } });
    assert.equal(signal.aborted, true);
    reply({ data: { plugins: ['stale'] } });
    await settle();
    assert.equal(editor.active, false);
    assert.equal(el('json').value, '');
    assert.deepEqual(el('packages').children, []);
});

test('the standard preset keeps extra plugins and refuses packages absent on the server', async () => {
    const { editor } = setup(async () => ({ data: { plugins: [...standardPackages, 'meteors-v1'] } }));
    editor.setContext({ session: { game: 'duel' } });
    assert.deepEqual((await editor.completeTemplate({ parameters: { 'Battle.Meteors': {} } })).plugins,
        [...standardPackages, 'meteors-v1']);
    assert.deepEqual(standardRules({ plugins: ['extension-v1'] }, standardPackages).plugins,
        [...standardPackages, 'extension-v1']);
    assert.throws(() => standardRules({}, ['movement-v1']), /нет штатных пакетов/);
    assert.throws(() => parseRulesDraft('{"plugins":["game","game"]}'), /повторения/);
    assert.deepEqual(parseRulesDraft('{"availableActions":null,"actions":{}}'), { actions: {} });
    assert.deepEqual(parseRulesDraft('{"availableActions":[]}'), { availableActions: [] });
    assert.throws(() => parseRulesDraft('{"actions":{"Move":[]}}'), /хотя бы один шаг/);
    assert.throws(() => parseRulesDraft('{"parameters":[]}'), /объектом JSON/);
    assert.throws(() => parseRulesDraft('{"packages":[]}'), /Неизвестное поле/);
});
