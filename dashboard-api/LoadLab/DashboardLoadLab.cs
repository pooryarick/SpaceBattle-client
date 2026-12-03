using System.Diagnostics;

namespace SpaceBattle.Dashboard;

internal sealed class DashboardLoadLab(ILogger<DashboardLoadLab> logger) : IHostedService
{
    private const int HistoryLimit = 14;
    private static readonly TimeSpan Tick = TimeSpan.FromMilliseconds(50);
    private readonly object _gate = new();
    private readonly List<LoadRun> _history = [];
    private bool _closing;

    public LoadRunSummary? Start(LoadScenario scenario)
    {
        lock (_gate)
        {
            if (_closing || _history.FirstOrDefault()?.IsActive == true) return null;
            var run = new LoadRun(scenario);
            _history.Insert(0, run);
            if (_history.Count > HistoryLimit) _history.RemoveAt(HistoryLimit);
            run.Completion = Task.Run(() => Execute(run));
            return run.Summary();
        }
    }

    public LoadRunSummary[] History()
    {
        lock (_gate) return _history.Select(run => run.Summary()).ToArray();
    }

    public LoadRun? Find(Guid id)
    {
        lock (_gate) return _history.Find(run => run.Id == id);
    }

    public Task StartAsync(CancellationToken cancellationToken) => Task.CompletedTask;

    public async Task StopAsync(CancellationToken cancellationToken)
    {
        LoadRun? active;
        lock (_gate)
        {
            _closing = true;
            active = _history.FirstOrDefault();
        }
        if (active is null) return;
        active.RequestStop();
        await active.Completion.WaitAsync(cancellationToken);
    }

    private async Task Execute(LoadRun run)
    {
        var scenario = run.Scenario;
        var measurements = new LoadMeasurements();
        var workers = new List<LoadWorker>(scenario.Workers);
        var started = Stopwatch.GetTimestamp();
        var last = 0d;
        var failed = false;

        void Sample(double elapsed, bool draining)
        {
            var (totals, point) = measurements.Take(elapsed, elapsed - last, draining);
            if (point.Seconds >= .15 || point.Counts.Offered != 0 || point.Counts.Completed != 0)
                run.Publish(totals, point);
            last = elapsed;
        }

        try
        {
            for (var index = 0; index < scenario.Workers; index++) workers.Add(new LoadWorker(scenario, measurements));
            using var timer = new PeriodicTimer(Tick);
            var sent = 0;
            var maxBurstBatch = scenario.Rate / 5;
            while (await timer.WaitForNextTickAsync(run.StopToken))
            {
                var elapsed = Stopwatch.GetElapsedTime(started).TotalSeconds;
                var due = Math.Min(scenario.Target(elapsed), sent + maxBurstBatch);
                for (; sent < due; sent++)
                    workers[sent % workers.Count].Submit((sent / workers.Count) % 4 == 0);
                if (elapsed - last >= .95) Sample(elapsed, false);
                if (elapsed >= scenario.DurationSeconds || workers.Any(worker => worker.Completion.IsFaulted)) break;
            }
        }
        catch (OperationCanceledException) when (run.StopToken.IsCancellationRequested) { }
        catch (Exception error)
        {
            failed = true;
            logger.LogError(error, "Could not complete load run {RunId}", run.Id);
        }
        finally
        {
            run.Drain();
            var elapsed = Stopwatch.GetElapsedTime(started).TotalSeconds;
            if (elapsed - last >= .15) Sample(elapsed, false);
            try
            {
                workers.ForEach(worker => worker.Drain());
                var all = Task.WhenAll(workers.Select(worker => worker.Completion));
                while (await Task.WhenAny(all, Task.Delay(950)) != all)
                    Sample(Stopwatch.GetElapsedTime(started).TotalSeconds, true);
                await all;
            }
            catch (Exception error)
            {
                failed = true;
                logger.LogError(error, "Could not drain load run {RunId}", run.Id);
            }
            finally
            {
                Sample(Stopwatch.GetElapsedTime(started).TotalSeconds, true);
                run.Finish(failed);
            }
        }
    }
}
