namespace SpaceBattle.Dashboard;

internal sealed record LoadRunSummary(Guid Id, DateTimeOffset StartedAt, LoadScenario Scenario, string Status,
    double ElapsedSeconds, LoadTotals Totals, string? Verdict, double? FirstRejectionSeconds);

internal sealed record LoadRunDetail(LoadRunSummary Run, LoadPoint[] Points);

internal sealed class LoadRun(LoadScenario scenario)
{
    private readonly object _gate = new();
    private readonly CancellationTokenSource _stop = new();
    private readonly List<LoadPoint> _points = [];
    private readonly DateTimeOffset _startedAt = DateTimeOffset.UtcNow;
    private LoadTotals _totals = LoadMeasurements.Empty();
    private string _status = "running";
    private string? _verdict;
    private double? _firstRejection;

    public Guid Id { get; } = Guid.NewGuid();
    public LoadScenario Scenario { get; } = scenario;
    public Task Completion { get; set; } = Task.CompletedTask;
    public CancellationToken StopToken => _stop.Token;
    public bool IsActive { get { lock (_gate) return _verdict is null; } }

    public bool RequestStop()
    {
        lock (_gate)
        {
            if (_verdict is not null || _status == "stopping") return false;
            _status = "stopping";
            _stop.Cancel();
            return true;
        }
    }

    public void Drain()
    {
        lock (_gate)
        {
            if (_status == "running") _status = "draining";
        }
    }

    public void Publish(LoadTotals totals, LoadPoint point)
    {
        lock (_gate)
        {
            _totals = totals;
            if (point.Counts.Rejected > 0) _firstRejection ??= point.ElapsedSeconds;
            _points.Add(point);
        }
    }

    public void Finish(bool failed)
    {
        lock (_gate)
        {
            _status = failed ? "failed" : _stop.IsCancellationRequested ? "stopped" : "complete";
            _verdict = _status == "complete"
                ? _totals.Wait.P95 <= Scenario.WaitBudgetMs && _totals.RejectionPct <= Scenario.RejectionBudgetPct
                    && _totals.Failed == 0 ? "passed" : "exceeded"
                : _status;
            _stop.Dispose();
        }
    }

    public LoadRunSummary Summary()
    {
        lock (_gate) return Describe();
    }

    public LoadRunDetail Details()
    {
        lock (_gate) return new(Describe(), _points.ToArray());
    }

    private LoadRunSummary Describe() => new(Id, _startedAt, Scenario, _status,
        _points.Count == 0 ? 0 : _points[^1].ElapsedSeconds, _totals, _verdict, _firstRejection);
}
