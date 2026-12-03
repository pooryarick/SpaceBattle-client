const percent = (part, total) => total > 0 ? 100 * part / total : null;
const perSecond = (value, seconds) => seconds > 0 ? value / seconds : null;

export function loadSamples(points, scenario) {
    const capacity = scenario.workers * scenario.capacity;
    const totals = { offered: 0, completed: 0, rejected: 0, failed: 0 };
    return points.map(point => {
        for (const key of Object.keys(totals)) totals[key] += point.counts[key];
        return {
            ...point,
            at: point.elapsedSeconds * 1000,
            capacity,
            waitBudget: scenario.waitBudgetMs,
            rejectionBudget: scenario.rejectionBudgetPct,
            cumulative: { ...totals }
        };
    });
}

export function loadDiagnostics(clocks, tooltipValue, colors, series) {
    return [
        {
            id: 'volume',
            charts: [
                { id: 'admissions', title: 'Приём и завершение', description: 'Команд в секунду', unit: ' / с', floor: 1,
                    emptyText: 'Нет операций за интервал', series: [
                        series('Принято', colors.blue, p => perSecond(p.counts.accepted, p.seconds)),
                        series('Успешно', colors.mint, p => perSecond(p.counts.completed - p.counts.failed, p.seconds)),
                        series('С ошибкой', colors.red, p => perSecond(p.counts.failed, p.seconds))
                    ] },
                { id: 'cumulative', title: 'Накопленные итоги', description: 'Команд с начала прогона', unit: '', floor: 1,
                    emptyText: 'Нет операций за интервал', series: [
                        series('Подано', colors.blue, p => p.cumulative.offered),
                        series('Успешно', colors.mint, p => p.cumulative.completed - p.cumulative.failed),
                        series('Отклонено', colors.amber, p => p.cumulative.rejected),
                        series('С ошибкой', colors.red, p => p.cumulative.failed)
                    ] },
                { id: 'rejections', title: 'Доля отказов', description: 'Отклонённые от всех поданных, %', unit: ' %', floor: 1,
                    emptyText: 'Нет поданных операций', series: [
                        series('Отказы', colors.red, p => percent(p.counts.rejected, p.counts.offered)),
                        series('Бюджет', colors.amber, p => p.rejectionBudget)
                    ] },
                { id: 'failures', title: 'Ошибка при выполнении', description: 'Ошибки от всех завершённых, %', unit: ' %', floor: 1,
                    emptyText: 'Нет завершённых операций', series: [
                        series('Ошибки выполнения', colors.red, p => percent(p.counts.failed, p.counts.completed))
                    ] }
            ]
        },
        {
            id: 'timing',
            charts: [
                { id: 'wait-budget', title: 'Бюджет ожидания', description: 'Ожидание до начала выполнения, мс', unit: ' мс', floor: .025,
                    emptyText: 'Нет замеров ожидания', series: [
                        series('Ожидание p95', colors.mint, p => p.counts.wait.p95),
                        series('Бюджет', colors.amber, p => p.waitBudget)
                    ] },
                { id: 'execution', title: 'Время выполнения', description: 'Работа внутри команды, мс', unit: ' мс', floor: .025,
                    emptyText: 'Нет завершённых операций', series: [
                        series('p50', colors.blue, p => p.counts.work.p50),
                        series('p95', colors.mint, p => p.counts.work.p95),
                        series('p99', colors.violet, p => p.counts.work.p99)
                    ] },
                { id: 'marked', title: 'Помеченные команды', description: 'Ожидание помеченной четверти команд, мс', unit: ' мс', floor: .025,
                    emptyText: 'Нет завершённых помеченных операций', series: [
                        series('p50', colors.blue, p => p.counts.priorityWait.p50),
                        series('p95', colors.mint, p => p.counts.priorityWait.p95),
                        series('p99', colors.violet, p => p.counts.priorityWait.p99),
                        series('p95 всех команд', colors.amber, p => p.counts.wait.p95)
                    ] },
                { id: 'headroom', title: 'Использование лимита', description: 'Незавершённые от общего лимита, %', unit: ' %', floor: 100,
                    emptyText: 'Нет замеров очереди', series: [
                        series('Текущее', colors.blue, p => percent(p.depth, p.capacity)),
                        series('Пик интервала', colors.amber, p => percent(p.counts.peakDepth, p.capacity))
                    ] }
            ]
        }
    ].map(group => ({ ...group, charts: group.charts.map(chart => ({ ...chart, clocks, tooltipValue })) }));
}

export const loadThroughput = run => perSecond(run.totals.completed, run.elapsedSeconds);

export const loadComparison = [
    { label: 'Средняя производительность', unit: ' / с', value: loadThroughput },
    { label: 'Ожидание p95', unit: ' мс', value: run => run.totals.wait.p95 },
    { label: 'Отказы', unit: ' %', changeUnit: ' п. п.', value: run => run.totals.rejectionPct },
    { label: 'Пик в системе', unit: '', value: run => run.totals.peakDepth }
];
