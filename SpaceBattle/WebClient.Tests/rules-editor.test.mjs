import assert from 'node:assert/strict';
import test from 'node:test';
import { createRulesEditor } from '../SpaceBattle.Http/wwwroot/play/rules-editor.mjs';
import { parseRulesDraft, standardPackages, standardRules } from '../SpaceBattle.Http/wwwroot/play/rules-draft.mjs';
import { meteorDefaults, startingRules } from '../SpaceBattle.Http/wwwroot/play/lobby-rules.mjs';

class Element extends EventTarget {
    value = '';
    textContent = '';
    dataset = {};
    children = [];
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    fire(type = 'click') { this.dispatchEvent(new Event(type)); }
}

function setup(readCatalog, readDetails) {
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
        root, template: (preset = el('fleet-preset').value) => startingRules('p1', 'p2', preset),
        request(path, options) {
            if (path === '/rule-library') return readCatalog(path, options);
            if (readDetails) return readDetails(path, options);
            if (path.endsWith('/preview')) throw new Error('No preview fixture.');
            return { data: { name: decodeURIComponent(path.split('/').at(-1)), actions: [], rules: [] } };
        }
    });
    return { editor, el };
}

const settle = () => new Promise(resolve => setImmediate(resolve));

test('a proposal started while loading the catalog uses the completed template', async () => {
    let reply;
    const { editor, el } = setup(() => new Promise(resolve => { reply = resolve; }));
    editor.setContext({ session: { game: 'duel' } });
    el('json-mode').checked = true;
    el('json-mode').fire('change');
    assert.equal(el('json').readOnly, true);
    assert.equal(el('meteors').disabled, true);
    const pending = editor.prepareProposal();
    const packages = [...standardPackages, 'battle-replay-v1'];
    reply({ data: { plugins: packages } });
    assert.deepEqual((await pending).plugins, packages);
    assert.equal(el('json').readOnly, false);
});

test('proposing edited JSON preserves the explicitly selected plugins', async () => {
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
    assert.deepEqual(sent.plugins, old.plugins);
    assert.deepEqual(sent.parameters, old.parameters);
    assert.equal(Object.hasOwn(sent, 'availableActions'), false);
    assert.deepEqual(parseRulesDraft(el('json').value), sent);
});

test('the published revision expands actions and defaults even when some plugin descriptions fail', async () => {
    const plugins = ['movement-v1', 'shooting-v1', 'limits-v1', 'extension-v1'];
    const original = { plugins, actions: { Rotation: ['custom-turn'] }, parameters: { Custom: null } };
    const { editor, el } = setup(async () => ({ data: { plugins } }), async path => {
        if (path === '/games/room%20one/rules/7/preview') return { data: {
            revision: 7, actions: { Movement: ['move'] }, parameters: { Custom: null, 'Battle.Limits': { battleRounds: 12 } },
            defaultedParameters: ['Battle.Limits'], itemKinds: ['Ship']
        } };
        const name = path.split('/').at(-1);
        if (name === 'extension-v1') throw new Error('Metadata unavailable');
        const rules = {
            'movement-v1': [{ name: 'Ship.Speed', defaults: null }],
            'shooting-v1': [{ name: 'Shooting.Projectile', defaults: null }],
            'limits-v1': [{ name: 'Battle.Limits', defaults: { battleRounds: 100 } }, { name: 'Threshold', defaults: 0 },
                { name: 'Enabled', defaults: false }, { name: 'Inherited' }]
        };
        const actions = name === 'limits-v1' ? [{ name: 'Rotation', defaultSteps: ['turn'] }] : [];
        return { data: { name, actions, rules: rules[name] } };
    });
    editor.setContext({ session: { game: 'room one' }, current: { revision: 7, rules: original } });
    el('json-mode').checked = true;
    el('json-mode').fire('change');
    assert.deepEqual(await editor.prepareProposal(), {
        plugins, actions: { Rotation: ['custom-turn'], Movement: ['move'] },
        parameters: { Custom: null, 'Battle.Limits': { battleRounds: 12 }, Threshold: 0, Enabled: false },
        availableActions: ['Movement']
    });
    assert.match(el('defaults-status').textContent, /версии 7/);
});

test('checking a catalog plugin changes the draft and keeps the configured parameters and action steps', async () => {
    const { editor, el } = setup(async path => {
        assert.equal(path, '/rule-library');
        return { data: { plugins: ['movement-v1', 'meteors-v1'] } };
    });
    editor.setContext({ session: { game: 'duel' } });
    el('json-mode').checked = true;
    el('json-mode').fire('change');
    await settle();
    el('json').value = '{"actions":{"Move":["Step"]},"parameters":{"rounds":3},"plugins":["movement-v1"]}';
    el('json').fire('input');
    const [movement, meteor] = el('packages').children.map(label => label.children[0]);
    assert.equal(movement.checked, true);
    assert.equal(meteor.checked, false);
    meteor.checked = true;
    meteor.fire('change');
    assert.deepEqual(editor.read(), { actions: { Move: ['Step'] }, parameters: { rounds: 3, 'Battle.Meteors': meteorDefaults },
        plugins: ['movement-v1', 'meteors-v1'] });
});

test('an invalid draft pauses the plugin controls without overwriting the text', async () => {
    const { editor, el } = setup(async () => ({ data: { plugins: ['movement-v1'] } }));
    editor.setContext({ session: { game: 'duel' } });
    el('json-mode').checked = true;
    el('json-mode').fire('change');
    await settle();
    el('json').value = '{"plugins":';
    el('json').fire('input');
    assert.equal(el('packages').children[0].children[0].disabled, true);
    assert.equal(el('fleet-preset').disabled, true);
    assert.equal(el('projectile-override').disabled, true);
    el('json-format').fire();
    assert.equal(el('json').value, '{"plugins":');
    assert.match(el('json-feedback').textContent, /синтаксис JSON/);
    assert.throws(() => editor.read(), /синтаксис JSON/);
});

test('form settings update the draft and preserve manual values when editing other fields', async () => {
    const { editor, el } = setup(async () => ({ data: { plugins: [...standardPackages, 'meteors-v1'] } }));
    editor.setContext({ session: { game: 'duel' } });
    el('json-mode').checked = true;
    el('json-mode').fire('change');
    await settle();
    assert.deepEqual(editor.read().plugins, standardPackages);
    const select = (name, index, value) => {
        const element = el(name).children[index].children[0];
        element.value = value;
        element.fire('change');
        return element;
    };
    const toggle = (name, checked) => {
        el(name).checked = checked;
        el(name).fire('change');
    };

    select('ship-options', 0, '3');
    toggle('projectile-override', true);
    const projectileSpeed = select('projectile-options', 0, '4');
    toggle('limit-override', true);
    select('limit-options', 0, '120');
    toggle('meteors', true);
    select('meteor-options', 1, '8');
    const draft = editor.read();
    assert.deepEqual(draft.parameters['Shooting.Projectile'], { speed: 4, damage: 1 });
    assert.deepEqual(draft.parameters['Battle.Limits'], { battleRounds: 120, projectileRounds: 30 });
    assert.deepEqual(draft.parameters['Battle.Meteors'], { ...meteorDefaults, intervalRounds: 8 });
    assert.equal(draft.parameters['Ship.Speed'], 3);
    assert.equal(draft.plugins.includes('meteors-v1'), true);

    draft.parameters['Shooting.Projectile'].speed = 17;
    draft.parameters.Extension = { mode: 'custom' };
    el('json').value = JSON.stringify(draft);
    el('json').fire('input');
    assert.equal(projectileSpeed.value, 'custom');
    select('projectile-options', 1, '3');
    el('fleet-preset').value = 'escort';
    el('fleet-preset').fire('change');
    assert.deepEqual(editor.read().parameters['Shooting.Projectile'], { speed: 17, damage: 3 });
    assert.deepEqual(editor.read().parameters['Fleet.Starting'].fleets.p2, ['fighter', 'fighter', 'tanker']);
    assert.deepEqual(editor.read().parameters.Extension, { mode: 'custom' });
    toggle('meteors', false);
    toggle('limit-override', false);
    assert.equal(Object.hasOwn(editor.read().parameters, 'Battle.Meteors'), false);
    assert.equal(Object.hasOwn(editor.read().parameters, 'Battle.Limits'), false);
    assert.equal(editor.read().plugins.includes('meteors-v1'), false);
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
    assert.throws(() => parseRulesDraft('{"plugins":[],"parameters":[]}'), /объектом JSON/);
    assert.throws(() => parseRulesDraft('{"packages":[]}'), /хотя бы один шаг/);
    assert.deepEqual(parseRulesDraft('{"schemaVersion":1,"sections":{"custom":{"limit":5}}}'),
        { schemaVersion: 1, sections: { custom: { limit: 5 } } });
});
