import assert from 'node:assert/strict';
import test from 'node:test';
import { createRulesEditor } from '../SpaceBattle.Http/wwwroot/play/rules-editor.mjs';
import { parseRulesDraft, standardPackages, standardRules } from '../SpaceBattle.Http/wwwroot/play/rules-draft.mjs';

class Element extends EventTarget {
    value = '';
    textContent = '';
    dataset = {};
    children = [];
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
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
    const editor = createRulesEditor({ root, request, template: () => ({ parameters: { 'Programs.Automatic': true } }) });
    const el = name => root.getElementById('lobby-' + name);
    return { editor, el };
}

const settle = () => new Promise(resolve => setImmediate(resolve));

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
    assert.deepEqual(editor.read(), { actions: { Move: ['Step'] }, parameters: { rounds: 3 },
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
    el('json-format').fire();
    assert.equal(el('json').value, '{"plugins":');
    assert.match(el('json-feedback').textContent, /синтаксис JSON/);
    assert.throws(() => editor.read(), /синтаксис JSON/);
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
    assert.throws(() => parseRulesDraft('{"actions":{"Move":[]}}'), /хотя бы один шаг/);
    assert.throws(() => parseRulesDraft('{"parameters":[]}'), /объектом JSON/);
    assert.throws(() => parseRulesDraft('{"packages":[]}'), /Неизвестное поле/);
});
