import { parseRulesDraft, proposalDraft, selectPackage, standardPackages, standardRules, withBattlePlayback } from './rules-draft.mjs';
import { meteorPackage, proposalMeteors } from './lobby-rules.mjs';
import { createRuleOptions } from './rule-options.mjs';

const print = rules => JSON.stringify(rules, null, 2);
const noMetadata = Object.freeze([]);
const partyKey = session => session && JSON.stringify([session.game, session.player]);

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
    const schemaStatus = byId('lobby-schema-status');
    let context = {};
    let catalog = [];
    let loading;
    let loaded = false;
    let templateDraft;
    let initialized = false;
    let selection = new Map();
    let metadata = noMetadata;
    let schemaRequest;
    let schemaKey;
    let schemaPackages;
    const drafts = new Map();
    const options = createRuleOptions({ root, template, change: updateDraft });

    function render() {
        const { session, current, busy } = context;
        const enabled = Boolean(session) && !busy;
        panel.hidden = !mode.checked;
        mode.disabled = !enabled;
        draft.readOnly = !enabled;
        fromTemplate.disabled = !enabled;
        fromCurrent.disabled = !enabled || !current;
        format.disabled = !enabled;
        refresh.disabled = !enabled || Boolean(loading);
        let rules;
        try {
            rules = parseRulesDraft(draft.value);
        } catch { /* Leave the draft editable and pause the controls that modify it. */ }
        const valid = Boolean(rules);
        const picked = rules?.plugins ?? [];
        syncSchema(mode.checked && session ? rules : undefined);
        options.render({ editing: mode.checked, enabled, rules, metadata, meteorAvailable: !loaded || catalog.includes(meteorPackage) });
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
                input.addEventListener('change', () => {
                    if (!input.disabled) updateDraft(rules => selectPackage(rules, name, input.checked));
                });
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
        if (!mode.checked || !context.session || context.busy) return;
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

    function cancelSchema() {
        schemaRequest?.abort();
        schemaRequest = undefined;
        schemaKey = undefined;
    }

    function syncSchema(rules) {
        if (!rules) {
            if (schemaRequest) cancelSchema();
            return;
        }
        const plugins = rules.plugins ?? [];
        const data = { plugins, parameters: rules.parameters };
        const key = JSON.stringify(data);
        if (key === schemaKey) return;
        cancelSchema();
        schemaKey = key;
        const packages = JSON.stringify(plugins);
        if (schemaPackages !== packages) {
            metadata = noMetadata;
            schemaPackages = packages;
        }
        if (!plugins.length) {
            schemaStatus.textContent = 'Выберите игровые пакеты, чтобы открыть их настройки.';
            return;
        }
        const controller = new AbortController();
        schemaRequest = controller;
        if (metadata === noMetadata) schemaStatus.textContent = 'Загружаем параметры боя…';
        receiveSchema(controller, data);
    }

    async function receiveSchema(controller, settings) {
        try {
            const { data } = await request('/rule-library/describe', { method: 'POST', data: settings,
                signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]) });
            if (schemaRequest !== controller) return;
            if (!Array.isArray(data?.rules)) throw new Error('Сервер не вернул описание параметров.');
            if (JSON.stringify(metadata) !== JSON.stringify(data.rules)) metadata = data.rules;
            schemaStatus.textContent = metadata.some(rule => rule?.schema) ? '' : 'Параметры выбранных пакетов можно задать в JSON.';
        } catch (error) {
            if (schemaRequest !== controller) return;
            metadata = noMetadata;
            schemaStatus.textContent = `Форма недоступна. Правила можно править в JSON. ${error.message}`;
        } finally {
            if (schemaRequest === controller) {
                schemaRequest = undefined;
                render();
            }
        }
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
        if (mode.checked && !initialized) {
            initialized = true;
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
    refresh.addEventListener('click', () => {
        cancelSchema();
        loadCatalog();
    });
    standard.addEventListener('click', () => change(() => standardRules(parseRulesDraft(draft.value), catalog)));

    return {
        get active() { return mode.checked; },
        read() { return parseRulesDraft(draft.value); },
        async prepareProposal() {
            const session = context.session;
            const initial = parseRulesDraft(draft.value);
            if (!loaded) await loadCatalog();
            if (context.session !== session) return initial;
            const rules = parseRulesDraft(draft.value);
            const prepared = withBattlePlayback(rules, catalog);
            if (prepared !== rules) change(() => prepared);
            return prepared;
        },
        async completeTemplate(rules) {
            if (!loaded) await loadCatalog();
            if (!catalog.includes('automatic-program-battle-v1')) return rules;
            if (proposalMeteors({ rules }) && !catalog.includes(meteorPackage))
                throw new Error('Выберите плагин метеоритов в редакторе JSON или снимите флажок «Метеориты».');
            return standardRules(rules, catalog);
        },
        setContext(value) {
            if (context.session !== value.session) {
                const previous = partyKey(context.session);
                if (previous && initialized) drafts.set(previous, { text: draft.value, active: mode.checked });
                const saved = drafts.get(partyKey(value.session));
                loading?.controller.abort();
                loading = null;
                cancelSchema();
                schemaPackages = undefined;
                metadata = noMetadata;
                loaded = false;
                templateDraft = undefined;
                catalog = [];
                initialized = Boolean(saved);
                draft.value = saved?.text ?? '';
                mode.checked = saved?.active ?? false;
                options.reset();
                feedback.textContent = '';
                catalogStatus.textContent = '';
                schemaStatus.textContent = '';
                context = value;
                if (mode.checked) loadCatalog();
            }
            context = value;
            render();
        }
    };
}
