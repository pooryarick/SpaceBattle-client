export const byId = id => document.getElementById(id);

export function announce(message) {
    byId('announcements').textContent = message;
}

export function showPage(page, { replace = false } = {}) {
    const hash = '#' + page;
    if (location.hash === hash) return;
    if (replace) {
        history.replaceState(null, '', hash);
        showFromLocation();
    } else {
        location.hash = hash;
    }
}

function showFromLocation() {
    const requested = location.hash.slice(1);
    const pages = [...document.querySelectorAll('[data-page]')];
    const defaultPage = pages.findIndex(section => section.id === 'battle');
    if (defaultPage > 0) pages.unshift(pages.splice(defaultPage, 1)[0]);
    const page = pages.find(section => section.id === requested) ?? pages[0];
    for (const section of pages) section.hidden = section !== page;
    for (const tab of document.querySelectorAll('[data-tab]')) {
        if (tab.dataset.tab === page.id) tab.setAttribute('aria-current', 'page');
        else tab.removeAttribute('aria-current');
    }
    document.dispatchEvent(new CustomEvent('play:navigation', { detail: page.id }));
}

window.addEventListener('hashchange', showFromLocation);
showFromLocation();
