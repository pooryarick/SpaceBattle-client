import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadComparison, loadDiagnostics, loadSamples } from '../SpaceBattle.Http/wwwroot/dashboard/lab-charts.mjs';

const scenario = { workers: 2, capacity: 20, waitBudgetMs: 10, rejectionBudgetPct: 2 };
const emptyLatency = { p50: null, p95: null, p99: null };
const colors = { blue: 'blue', mint: 'mint', amber: 'amber', red: 'red', violet: 'violet' };
const clocks = {};
const format = String;
const groups = loadDiagnostics(clocks, format, colors, (label, color, value) => ({ label, color, value }));
const charts = Object.fromEntries(groups.flatMap(group => group.charts.map(chart => [chart.id, chart])));
const readings = (id, sample) => charts[id].series.map(series => series.value(sample));

function point(elapsedSeconds, seconds, depth, counts, draining = false) {
    return { elapsedSeconds, seconds, depth, draining, counts: {
        offered: 0, accepted: 0, rejected: 0, completed: 0, failed: 0, peakDepth: 0,
        wait: emptyLatency, work: emptyLatency, priorityWait: emptyLatency, ...counts
    } };
}

test('operation charts include drain completions and distinguish admission refusals from execution failures', () => {
    const samples = loadSamples([
        point(2, 2, 20, { offered: 100, accepted: 90, rejected: 10, completed: 70, failed: 7 }),
        point(4, 2, 0, { completed: 20, failed: 1 }, true)
    ], scenario);

    assert.deepEqual(samples.map(sample => sample.at), [2000, 4000]);
    assert.equal(samples[1].draining, true);
    assert.deepEqual(readings('admissions', samples[0]), [45, 31.5, 3.5]);
    assert.deepEqual(readings('cumulative', samples[0]), [100, 63, 10, 7]);
    assert.deepEqual(readings('cumulative', samples[1]), [100, 82, 10, 8]);
    assert.deepEqual(readings('rejections', samples[0]), [10, 2]);
    assert.deepEqual(readings('rejections', samples[1]), [null, 2]);
    assert.deepEqual(readings('failures', samples[0]), [10]);
    assert.deepEqual(readings('failures', samples[1]), [5]);
});

test('latency charts retain their own percentiles and saturation uses the combined worker limit', () => {
    const [sample] = loadSamples([point(1, 1, 10, {
        peakDepth: 36,
        wait: { p50: 2, p95: 15, p99: 20 },
        work: { p50: .002, p95: .005, p99: .01 },
        priorityWait: { p50: 1, p95: 3, p99: 4 }
    })], scenario);

    assert.deepEqual(readings('wait-budget', sample), [15, 10]);
    assert.deepEqual(readings('execution', sample), [.002, .005, .01]);
    assert.deepEqual(readings('marked', sample), [1, 3, 4, 15]);
    assert.deepEqual(readings('headroom', sample), [25, 90]);
    assert.equal(charts.headroom.floor, 100);
    assert.ok(Object.values(charts).every(chart => chart.clocks === clocks && chart.tooltipValue === format));
});

test('missing observations stay distinct from measured zero', () => {
    const [sample] = loadSamples([point(0, 0, 0, {})], scenario);
    assert.deepEqual(readings('admissions', sample), [null, null, null]);
    assert.deepEqual(readings('execution', sample), [null, null, null]);
    assert.deepEqual(readings('failures', sample), [null]);
    assert.deepEqual(readings('headroom', sample), [0, 0]);
});

test('paired charts and comparison table share run-wide values and units', () => {
    const run = { elapsedSeconds: 3, totals: {
        completed: 180, wait: { p95: 5 }, rejectionPct: 1.5, peakDepth: 20
    } };
    assert.deepEqual(loadComparison.map(metric => metric.value(run)), [60, 5, 1.5, 20]);
    assert.equal(loadComparison[0].value({ ...run, elapsedSeconds: 0 }), null);
    assert.equal(loadComparison[2].unit, ' %');
    assert.equal(loadComparison[2].changeUnit, ' п. п.');
});
