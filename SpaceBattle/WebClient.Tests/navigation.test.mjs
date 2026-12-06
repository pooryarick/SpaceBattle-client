import test from 'node:test';
import assert from 'node:assert/strict';

test('links and direct addresses follow login, lobby, live battle, then results', async () => {
    const ids = ['login', 'bots', 'lobby', 'battle', 'replays'];
    const pages = ids.map(id => ({ id }));
    const tabs = ids.map(tab => ({
        dataset: { tab },
        setAttribute(name, value) { this[name] = value; },
        removeAttribute(name) { delete this[name]; }
    }));
    const visited = [];
    globalThis.location = { hash: '#battle' };
    globalThis.history = { replaceState: (_, __, hash) => { location.hash = hash; } };
    globalThis.window = new EventTarget();
    globalThis.document = {
        querySelectorAll: selector => selector === '[data-page]' ? pages : tabs,
        dispatchEvent: event => visited.push(event.detail)
    };
    const { resetNavigation, unlockBattle } = await import('../SpaceBattle.Http/wwwroot/play/shell.mjs');
    const open = page => {
        location.hash = '#' + page;
        window.dispatchEvent(new Event('hashchange'));
    };
    const expect = (page, available) => {
        assert.deepEqual(pages.filter(section => !section.hidden).map(section => section.id), [page]);
        assert.deepEqual(tabs.filter(tab => !tab.hidden).map(tab => tab.dataset.tab), available);
        assert.equal(tabs.find(tab => tab['aria-current'] === 'page').dataset.tab, page);
    };
    expect('login', ['login']);
    assert.equal(location.hash, '#login');
    unlockBattle(true);
    expect('login', ['login']);

    resetNavigation(true);
    open('replays');
    expect('lobby', ['login', 'bots', 'lobby']);
    assert.equal(location.hash, '#lobby');
    unlockBattle();
    open('battle');
    expect('battle', ['login', 'bots', 'lobby', 'battle', 'replays']);
    open('bots');
    expect('bots', ['login', 'bots', 'lobby', 'battle', 'replays']);
    unlockBattle(true);
    expect('bots', ['login', 'bots', 'lobby', 'battle', 'replays']);
    open('replays');
    expect('replays', ['login', 'bots', 'lobby', 'battle', 'replays']);
    unlockBattle();
    open('main');
    expect('replays', ['login', 'bots', 'lobby', 'battle', 'replays']);

    resetNavigation(true);
    expect('lobby', ['login', 'bots', 'lobby']);
    resetNavigation(false);
    expect('login', ['login']);
    assert.deepEqual(visited, ['login', 'lobby', 'battle', 'bots', 'replays', 'lobby', 'login']);
});
