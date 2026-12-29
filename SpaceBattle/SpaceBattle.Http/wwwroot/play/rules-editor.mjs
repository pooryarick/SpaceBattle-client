import { parseRulesDraft, proposalDraft, selectPackage, standardPackages, standardRules, withBattlePlayback } from './rules-draft.mjs';
import { meteorPackage } from './lobby-rules.mjs';
import { createRuleOptions, setMeteors } from './rule-options.mjs';

const print = rules => JSON.stringify(rules, null, 2);

export function createRulesEditor({ request, template, root = document }) {
    const byId = id => root.getElementById(id);
    const mode = byId('lobby-json-mode');
    const panel = byId('lobby-rules-editor');
    const draft = byId('lobby-json');
    const feedback = byId('lobby-json-feedback');
    const fromTemplate = byId('lobby-json-template');
    const fromCurrent = byId('lobby-json-current');
    const format = byId('lobby-json-format');
    const refresh = byId('lobby-catalog-refresh');
    const standard = byId('lobby-standard-packages');
    const list = byId('lobby-packages');
    const catalogStatus = byId('lobby-catalog-status');
    let context = {};
    let catalog = [];
    let loading;
    let loaded = false;
    let templateDraft;
    let selection = new Map();
    const options = createRuleOptions({ root, template, change: updateDraft });

    function render() {
        const { session, current, busy } = context;
        const enabled = Boolean(session) && !busy && !loading;
        panel.hidden = !mode.checked;
        mode.disabled = !session || busy;
        draft.readOnly = !enabled;
        fromTemplate.disabled = !enabled;
        fromCurrent.disabled = !enabled || !current;
        format.disabled = !enabled;
        refresh.disabled = !enabled;
        let rules;
        try {
            rules = parseRulesDraft(draft.value);
        } catch { /* Leave the draft editable and pause the controls that modify it. */ }
        const valid = Boolean(rules);
        const picked = rules?.plugins ?? [];
        options.render({ editing: mode.checked, enabled, rules, meteorAvailable: !loaded || catalog.includes(meteorPackage) });
        standard.disabled = !enabled || !catalog.length || !valid;
        const names = [...new Set([...catalog, ...picked])];
        if (names.length !== selection.size || names.some(name => !selection.has(name))) {
            selection = new Map();
            list.replaceChildren(...names.map(name => {
                const label = root.createElement('label');
                label.className = 'checkbox';
                const input = root.createElement('input');
                input.type = 'checkbox';
                const text = root.createElement('span');
                label.append(input, text);
                selection.set(name, { input, text });
                input.addEventListener('change', () => updateDraft(rules => name === meteorPackage
                    ? setMeteors(rules, input.checked)
                    : selectPackage(rules, name, input.checked)));
                return label;
            }));
        }
        for (const [name, { input, text }] of selection) {
            const available = catalog.includes(name);
            input.checked = picked.includes(name);
            input.disabled = !enabled || !valid || (!available && !input.checked);
            text.textContent = available || !loaded ? name : `${name} (нет в каталоге)`;
        }
    }

    function updateDraft(update) {
        change(() => update(parseRulesDraft(draft.value)));
    }

    function change(next) {
        templateDraft = undefined;
        try {
            draft.value = print(next());
            feedback.textContent = '';
            feedback.dataset.error = 'false';
        } catch (error) {
            feedback.textContent = error.message;
            feedback.dataset.error = 'true';
        }
        render();
    }

    function withStandardPackages(rules) {
        return standardPackages.every(name => catalog.includes(name)) ? standardRules(rules, catalog) : rules;
    }

    function loadCatalog() {
        if (!context.session) return;
        if (loading) return loading.promise;
        const requestHandle = { controller: new AbortController() };
        loading = requestHandle;
        catalogStatus.textContent = 'Загружаем список плагинов…';
        render();
        requestHandle.promise = receiveCatalog(requestHandle);
        return requestHandle.promise;
    }

    async function receiveCatalog(requestHandle) {
        try {
            const { data } = await request('/rule-library', { signal: requestHandle.controller.signal });
            if (loading !== requestHandle) return;
            if (!Array.isArray(data?.plugins) || data.plugins.some(name => typeof name !== 'string'))
                throw new Error('Сервер вернул неверный список плагинов.');
            catalog = [...new Set(data.plugins)];
            loaded = true;
            if (draft.value === templateDraft) {
                draft.value = print(withStandardPackages(parseRulesDraft(draft.value)));
                templateDraft = undefined;
            }
            catalogStatus.textContent = catalog.length ? '' : 'Сервер пока не опубликовал игровые пакеты.';
        } catch (error) {
            if (loading !== requestHandle) return;
            catalogStatus.textContent = `Каталог недоступен. Поле plugins можно заполнить вручную. ${error.message}`;
        } finally {
            if (loading === requestHandle) {
                loading = null;
                render();
            }
        }
    }

    mode.addEventListener('change', () => {
        if (mode.checked && !draft.value) {
            if (context.current) change(() => proposalDraft(context.current.rules));
            else {
                try { draft.value = print(withStandardPackages(template())); }
                catch { draft.value = print(withStandardPackages({ parameters: { 'Programs.Automatic': true } })); }
                if (!loaded) templateDraft = draft.value;
            }
        }
        render();
        if (mode.checked && !loaded) loadCatalog();
    });
    draft.addEventListener('input', () => {
        templateDraft = undefined;
        feedback.textContent = '';
        render();
    });
    fromTemplate.addEventListener('click', () => change(() => withStandardPackages(options.template())));
    fromCurrent.addEventListener('click', () => change(() => proposalDraft(context.current.rules)));
    format.addEventListener('click', () => change(() => parseRulesDraft(draft.value)));
    refresh.addEventListener('click', loadCatalog);
    standard.addEventListener('click', () => change(() => standardRules(parseRulesDraft(draft.value), catalog)));

    return {
        get active() { return mode.checked; },
        read() { return parseRulesDraft(draft.value); },
        async prepareProposal() {
            const session = context.session;
            const text = draft.value;
            if (!loaded) await loadCatalog();
            const rules = parseRulesDraft(context.session === session ? draft.value : text);
            if (context.session !== session) return rules;
            const prepared = withBattlePlayback(rules, catalog);
            if (prepared !== rules) change(() => prepared);
            return prepared;
        },
        async completeTemplate(rules) {
            if (!loaded) await loadCatalog();
            if (!catalog.includes('automatic-program-battle-v1')) return rules;
            if (rules.parameters['Battle.Meteors'] && !catalog.includes('meteors-v1'))
                throw new Error('Выберите плагин метеоритов в редакторе JSON или снимите флажок «Метеориты».');
            return standardRules(rules, catalog);
        },
        setContext(value) {
            if (context.session !== value.session) {
                loading?.controller.abort();
                loading = null;
                loaded = false;
                templateDraft = undefined;
                catalog = [];
                draft.value = '';
                mode.checked = false;
                options.reset();
                feedback.textContent = '';
                catalogStatus.textContent = '';
            }
            context = value;
            render();
        }
    };
}
