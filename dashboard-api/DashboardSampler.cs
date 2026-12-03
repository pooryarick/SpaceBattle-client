using System.Diagnostics;
using SpaceBattle.Lib;

namespace SpaceBattle.Dashboard;

internal sealed class DashboardSampler(DashboardMetrics metrics, IServerApplication application) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var process = Process.GetCurrentProcess();
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(DashboardMetrics.StepSeconds));
        var previous = ProcessSample.Capture(process);
        long sequence = 0;
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            var current = ProcessSample.Capture(process);
            var seconds = Stopwatch.GetElapsedTime(previous.Timestamp, current.Timestamp).TotalSeconds;
            var cpu = 100 * (current.Cpu - previous.Cpu).TotalSeconds / (seconds * Environment.ProcessorCount);
            metrics.Publish(new(++sequence, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), seconds, Math.Clamp(cpu, 0, 100),
                current.RssBytes, current.PrivateBytes, GC.GetTotalMemory(false), current.Gc0 - previous.Gc0,
                current.Gc1 - previous.Gc1, current.Gc2 - previous.Gc2, (current.GcPause - previous.GcPause).TotalMilliseconds,
                ThreadPool.ThreadCount, ThreadPool.PendingWorkItemCount, metrics.Http.InFlight, metrics.Http.TakeInterval()),
                ReadRuntime(application.Runtime));
            previous = current;
        }
    }

    private static DashboardRuntime ReadRuntime(IGameRuntime runtime)
    {
        var games = runtime.Games.Select(host => (host.Id, host.State, host.Thread)).ToArray();
        var members = runtime.Server.Threads;
        var workerIds = members.ToDictionary(member => member.Thread, member => member.Id);
        var gamesByThread = games.Where(game => IsActive(game.State)).ToLookup(game => game.Thread);
        var workers = members.Select(member =>
        {
            var state = member.Completion switch
            {
                { IsFaulted: true } => "Faulted",
                { IsCompleted: true } => "Stopped",
                null => "Created",
                _ => member.Thread is ServerThread { IsStopping: true } ? "Stopping" : "Running"
            };
            return new DashboardWorker(member.Id, member.Thread.ThreadId, state, gamesByThread[member.Thread].Count());
        }).ToArray();
        var serverState = runtime.Server.IsRunning ? "Running"
            : workers.Any(worker => worker.State is "Running" or "Stopping") ? "Stopping"
            : workers.Any(worker => worker.State is "Stopped" or "Faulted") ? "Stopped" : "Created";
        return new(serverState, runtime.Server.ThreadCount, workers, games.Select(game =>
            new DashboardGame(game.Id, game.State.ToString(),
                IsActive(game.State) ? workerIds.GetValueOrDefault(game.Thread) : null))
            .OrderBy(game => game.Id, StringComparer.Ordinal).ToArray());
    }

    private static bool IsActive(GameHostState state) => state is GameHostState.Running or GameHostState.Moving;

    private readonly record struct ProcessSample(long Timestamp, TimeSpan Cpu, long RssBytes, long PrivateBytes,
        int Gc0, int Gc1, int Gc2, TimeSpan GcPause)
    {
        public static ProcessSample Capture(Process process)
        {
            process.Refresh();
            return new(Stopwatch.GetTimestamp(), process.TotalProcessorTime, process.WorkingSet64, process.PrivateMemorySize64,
                GC.CollectionCount(0), GC.CollectionCount(1), GC.CollectionCount(2), GC.GetTotalPauseDuration());
        }
    }
}
