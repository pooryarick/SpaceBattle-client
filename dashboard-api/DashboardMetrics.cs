using SpaceBattle.Lib;

namespace SpaceBattle.Dashboard;

internal sealed record DashboardPoint(long Sequence, long At, double Seconds, double CpuPct, long RssBytes,
    long PrivateBytes, long ManagedBytes, int Gc0, int Gc1, int Gc2, double GcPauseMs, int PoolThreads, long PoolQueue,
    int InFlight, HttpInterval?[] Http);

internal sealed record DashboardWorker(string Id, int ThreadId, string State, int Games);

internal sealed record DashboardGame(string Id, string State, string? Worker);

internal sealed record DashboardRuntime(string State, int ThreadCount, DashboardWorker[] Workers, DashboardGame[] Games);

internal sealed record DashboardSnapshot(string Epoch, int StepSeconds, int InboxCapacity, int QuantumBudgetMs,
    string QueueMode, int LogicalProcessors, long StartedAt, string[] Routes, double[] BucketLimitsMs,
    DashboardRuntime? Runtime, DashboardPoint[] Points);

internal sealed class DashboardMetrics(ServerOptions options)
{
    public const int StepSeconds = 2;
    private const int RetainedPoints = 3600 / StepSeconds;
    private readonly object _gate = new();
    private readonly Queue<DashboardPoint> _points = new(RetainedPoints);
    private readonly string _epoch = Guid.NewGuid().ToString("N");
    private readonly long _startedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
    private DashboardRuntime? _publishedRuntime;

    public HttpMeasurements Http { get; } = new();

    public void Publish(DashboardPoint point, DashboardRuntime? runtime)
    {
        lock (_gate)
        {
            if (_points.Count == RetainedPoints) _points.Dequeue();
            _points.Enqueue(point);
            _publishedRuntime = runtime;
        }
    }

    public DashboardSnapshot Read(int minutes, string? epoch, long after, long? until)
    {
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var end = Math.Clamp(until ?? now, 0, now);
        var cutoff = end - minutes * 60_000L;
        lock (_gate)
        {
            var sequence = epoch == _epoch ? after : 0;
            return new(_epoch, StepSeconds, options.InboxCapacity, options.QuantumMilliseconds,
                options.PriorityQueues ? "priority" : "fifo", Environment.ProcessorCount, _startedAt, Http.Routes,
                HttpMeasurements.BucketLimitsMs, _publishedRuntime,
                _points.Where(point => point.At >= cutoff && point.At <= end && point.Sequence > sequence).ToArray());
        }
    }
}
