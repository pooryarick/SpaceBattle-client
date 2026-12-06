export const byId = id => document.getElementById(id);

const routes = {
    login: ['login'],
    lobby: ['login', 'bots', 'lobby'],
    battle: ['login', 'bots', 'lobby', 'battle', 'replays'],
    finished: ['login', 'bots', 'lobby', 'battle', 'replays']
};
let stage = 'login';
let visiblePage;

export function announce(message) {
    byId('announcements').textContent = message;
}

export function resetNavigation(signedIn) {
    stage = signedIn ? 'lobby' : 'login';
    showFromLocation();
}

export function unlockBattle(finished = false) {
    if (stage === 'login' || stage === 'finished') return;
    const next = finished ? 'finished' : 'battle';
    if (next === stage) return;
    stage = next;
    showFromLocation();
}

export function showPage(page, { replace = false } = {}) {
    const hash = '#' + accessiblePage(page);
    if (location.hash === hash) return;
    if (replace) {
        history.replaceState(null, '', hash);
        showFromLocation();
    } else {
        location.hash = hash;
    }
}

function accessiblePage(requested) {
    if (routes[stage].includes(requested)) return requested;
    return stage === 'finished' ? 'battle' : stage;
}

function showFromLocation() {
    const requested = location.hash.slice(1);
    const page = accessiblePage(requested === 'main' ? visiblePage : requested);
    if (requested && requested !== 'main' && requested !== page)
        history.replaceState(null, '', '#' + page);
    for (const section of document.querySelectorAll('[data-page]')) section.hidden = section.id !== page;
    for (const tab of document.querySelectorAll('[data-tab]')) {
        tab.hidden = !routes[stage].includes(tab.dataset.tab);
        if (tab.dataset.tab === page) tab.setAttribute('aria-current', 'page');
        else tab.removeAttribute('aria-current');
    }
    if (visiblePage === page) return;
    visiblePage = page;
    document.dispatchEvent(new CustomEvent('play:navigation', { detail: page }));
}

window.addEventListener('hashchange', showFromLocation);
showFromLocation();
