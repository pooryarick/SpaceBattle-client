import test from 'node:test';
import assert from 'node:assert/strict';

test('only an open recording can show the map, including for visitors without a session', async () => {
    const ids = ['login', 'bots', 'lobby', 'battle', 'replays'];
    const pages = ids.map(id => ({ id }));
    const tabs = ids.filter(tab => tab !== 'battle').map(tab => ({
        dataset: { tab },
        setAttribute(name, value) { this[name] = value; },
        removeAttribute(name) { delete this[name]; }
    }));
    const visited = [];
    globalThis.location = { hash: '#battle' };
    globalThis.history = { replaceState: (_, __, hash) => { location.hash = hash; } };
    globalThis.window = new EventTarget();
    globalThis.document = {
        getElementById: () => null,
        querySelectorAll: selector => selector === '[data-page]' ? pages : tabs,
        dispatchEvent: event => visited.push(event.detail)
    };
    const { resetNavigation, setReplayOpen } = await import('../SpaceBattle.Http/wwwroot/play/shell.mjs');
    const open = page => {
        location.hash = '#' + page;
        window.dispatchEvent(new Event('hashchange'));
    };
    const expect = (page, available) => {
        assert.deepEqual(pages.filter(section => !section.hidden).map(section => section.id), [page]);
        assert.deepEqual(tabs.filter(tab => !tab.hidden).map(tab => tab.dataset.tab), available);
        assert.equal(tabs.find(tab => tab['aria-current'] === 'page').dataset.tab, page === 'battle' ? 'replays' : page);
    };
    const guest = ['login', 'replays'];
    const pilot = ['login', 'bots', 'lobby', 'replays'];
    expect('replays', guest);
    assert.equal(location.hash, '#replays');
    open('lobby');
    expect('login', guest);

    resetNavigation(true);
    open('battle');
    expect('replays', pilot);
    open('bots');
    expect('bots', pilot);
    open('battle');
    expect('replays', pilot);
    resetNavigation(false);
    expect('replays', guest);

    setReplayOpen(true);
    open('battle');
    expect('battle', guest);
    open('main');
    expect('battle', guest);

    setReplayOpen(false);
    expect('replays', guest);
    assert.deepEqual(visited, ['replays', 'login', 'replays', 'bots', 'replays', 'battle', 'replays']);
});
