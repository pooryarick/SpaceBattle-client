import { parseRulesDraft, proposalDraft, selectPackage, standardPackages, standardRules } from './rules-draft.mjs';
import { expandRules } from './rules-defaults.mjs';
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
    const fillDefaults = byId('lobby-json-defaults');
    const defaultsStatus = byId('lobby-defaults-status');
    const format = byId('lobby-json-format');
    const refresh = byId('lobby-catalog-refresh');
    const standard = byId('lobby-standard-packages');
    const list = byId('lobby-packages');
    const catalogStatus = byId('lobby-catalog-status');
    let context = {};
    let catalog = [];
    let loading;
    let expanding;
    let loaded = false;
    let packages = new Map();
    let sourceProposal;
    let expectedProposal;
    let selection = new Map();
    const options = createRuleOptions({ root, template, change: updateDraft });

    function render() {
        const { session, current, busy } = context;
        const enabled = Boolean(session) && !busy && !loading && !expanding;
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
        const editableWithForm = valid && (!Object.hasOwn(rules, 'schemaVersion') || rules.schemaVersion === 1)
            && !rules.sections && (!rules.plugins || Array.isArray(rules.plugins))
            && (rules.actions == null || !Array.isArray(rules.actions));
        const picked = editableWithForm ? rules.plugins ?? [] : [];
        options.render({ editing: mode.checked, enabled, rules: editableWithForm ? rules : undefined,
            meteorAvailable: !loaded || catalog.includes(meteorPackage) });
        fillDefaults.disabled = !enabled || !valid;
        standard.disabled = !enabled || !catalog.length || !editableWithForm;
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
            input.disabled = !enabled || !editableWithForm || (!available && !input.checked);
            text.textContent = available || !loaded ? name : `${name} (нет в каталоге)`;
        }
    }

    function updateDraft(update) {
        change(() => update(parseRulesDraft(draft.value)));
    }

    function change(next) {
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

    function fill({ proposal, transform = rules => rules } = {}) {
        if (expanding) return expanding.promise;
        const { session } = context;
        if (!session) return;
        const job = { controller: new AbortController() };
        const original = draft.value;
        expanding = job;
        defaultsStatus.textContent = 'Загружаем значения по умолчанию…';
        render();
        job.promise = (async () => {
            try {
                if (!loaded) await loadCatalog();
                if (expanding !== job || draft.value !== original) return;
                const rules = transform(parseRulesDraft(original));
                const result = await expandRules(rules, { request, game: session.game, revision: proposal?.revision,
                    catalog, packages, signal: job.controller.signal });
                if (expanding !== job || draft.value !== original) return;
                change(() => result.rules);
                if (result.customFormat) {
                    defaultsStatus.textContent = 'Этот формат обрабатывает сервер. Для подстановки используйте JSON опубликованной версии.';
                } else if (result.missing.length) {
                    const names = result.missing.join(', ');
                    defaultsStatus.textContent = result.usedPreview
                        ? `Применяемые правила загружены из версии ${proposal.revision}. Каталог не вернул описания пакетов ${names}.`
                        : `Каталог не вернул описания пакетов ${names}. Предложите правила и нажмите «Из текущей версии», чтобы получить применяемый JSON с сервера.`;
                } else {
                    defaultsStatus.textContent = result.previewUnavailable
                        ? 'Текущая версия недоступна для просмотра. Подставлены значения из каталога плагинов.'
                        : '';
                }
            } catch (error) {
                if (expanding !== job) return;
                defaultsStatus.textContent = '';
                feedback.textContent = error.message;
                feedback.dataset.error = 'true';
            } finally {
                if (expanding === job) {
                    expanding = null;
                    render();
                }
            }
        })();
        return job.promise;
    }

    function useCurrent(proposal) {
        sourceProposal = proposal;
        change(() => proposalDraft(proposal.rules));
        return fill({ proposal });
    }

    function useTemplate() {
        sourceProposal = undefined;
        change(() => {
            try { return options.template(); }
            catch { return { parameters: { 'Programs.Automatic': true } }; }
        });
        return fill({ transform: withStandardPackages });
    }

    mode.addEventListener('change', () => {
        if (mode.checked && !draft.value) {
            if (context.current) useCurrent(context.current);
            else useTemplate();
        }
        render();
    });
    draft.addEventListener('input', () => {
        defaultsStatus.textContent = '';
        feedback.textContent = '';
        render();
    });
    fromTemplate.addEventListener('click', useTemplate);
    fromCurrent.addEventListener('click', () => useCurrent(context.current));
    fillDefaults.addEventListener('click', () => {
        const selected = editorPlugins();
        const original = sourceProposal?.rules?.plugins;
        const samePlugins = original && selected?.length === original.length && original.every(name => selected.includes(name));
        fill({ proposal: samePlugins ? sourceProposal : undefined });
    });
    format.addEventListener('click', () => change(() => parseRulesDraft(draft.value)));
    refresh.addEventListener('click', () => {
        packages = new Map();
        loadCatalog();
    });
    standard.addEventListener('click', () => fill({ transform: rules => standardRules(rules, catalog) }));

    function editorPlugins() {
        try { return parseRulesDraft(draft.value).plugins; }
        catch { return undefined; }
    }

    return {
        get active() { return mode.checked; },
        read() { return parseRulesDraft(draft.value); },
        async prepareProposal() {
            const session = context.session;
            const text = draft.value;
            await expanding?.promise;
            return parseRulesDraft(context.session === session ? draft.value : text);
        },
        async completeTemplate(rules) {
            if (!loaded) await loadCatalog();
            if (!catalog.includes('automatic-program-battle-v1')) return rules;
            if (rules.parameters['Battle.Meteors'] && !catalog.includes('meteors-v1'))
                throw new Error('Выберите плагин метеоритов в редакторе JSON или снимите флажок «Метеориты».');
            return standardRules(rules, catalog);
        },
        expectPublished(revision) {
            const rules = parseRulesDraft(draft.value);
            if (Number.isSafeInteger(revision) && rules.schemaVersion == null && rules.plugins)
                expectedProposal = { revision, text: draft.value };
        },
        setContext(value) {
            if (context.session !== value.session) {
                loading?.controller.abort();
                expanding?.controller.abort();
                loading = null;
                expanding = null;
                loaded = false;
                catalog = [];
                packages = new Map();
                sourceProposal = undefined;
                expectedProposal = undefined;
                draft.value = '';
                mode.checked = false;
                options.reset();
                feedback.textContent = '';
                catalogStatus.textContent = '';
                defaultsStatus.textContent = '';
            }
            context = value;
            if (expectedProposal && value.current?.revision >= expectedProposal.revision) {
                const expected = expectedProposal;
                expectedProposal = undefined;
                if (mode.checked && draft.value === expected.text && value.current.revision === expected.revision)
                    useCurrent(value.current);
            }
            render();
        }
    };
}
