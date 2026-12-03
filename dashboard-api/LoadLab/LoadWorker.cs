using System.Diagnostics;
using SpaceBattle.Lib;

namespace SpaceBattle.Dashboard;

internal sealed class LoadWorker
{
    private readonly ServerThread _thread;
    private readonly IGameRunner? _game;
    private readonly LoadScenario _scenario;
    private readonly LoadMeasurements _measurements;
    private readonly Action _work;
    private readonly ExceptionFactory _exceptions = new();
    private int _depth;

    public LoadWorker(LoadScenario scenario, LoadMeasurements measurements)
    {
        _scenario = scenario;
        _measurements = measurements;
        _work = CreateWork(scenario.Workload);
        ICommandQueue inbox = scenario.Queue == "priority"
            ? new PriorityCommandQueue(scenario.Capacity, new object(), new SemaphoreSlim(0), new())
            : new BlockingCommandQueue(scenario.Capacity);
        _thread = new ServerThread(inbox, new BlockingCommandQueue(), new QueueScheduler(), new BenchmarkErrors(), _exceptions);
        if (scenario.Workload != "inbox")
            _game = new GameRunner(new Game("load-lab", new GameQueue(), BenchmarkScope.Instance,
                new TimeQuantum(TimeSpan.FromMilliseconds(5), TimeProvider.System)), _thread);
        Completion = _thread.Start();
    }

    public Task Completion { get; }

    public void Submit(bool priority)
    {
        var depth = Interlocked.Increment(ref _depth);
        if (!_measurements.Admit(depth, _scenario.Capacity))
        {
            Interlocked.Decrement(ref _depth);
            return;
        }
        ICommand command = new Operation(this, Stopwatch.GetTimestamp(), priority);
        if (_game is not null) command = new PostToGameCommand(_game, command);
        if (priority && _scenario.Queue == "priority") command = new PrioritizedCommand(command, 1);
        if (_thread.TryAdd(command)) return;
        Interlocked.Decrement(ref _depth);
        _measurements.RejectQueued();
    }

    public void Drain()
    {
        if (!Completion.IsCompleted) _thread.Add(new SoftStopCommand(_thread, _exceptions));
    }

    private void Execute(long submitted, bool priority)
    {
        var started = Stopwatch.GetTimestamp();
        var failed = false;
        try
        {
            _work();
            if (_scenario.WorkMicroseconds > 0)
            {
                var end = started + (long)(_scenario.WorkMicroseconds * Stopwatch.Frequency / 1_000_000d);
                while (Stopwatch.GetTimestamp() < end) Thread.SpinWait(12);
            }
        }
        catch
        {
            failed = true;
            throw;
        }
        finally
        {
            _measurements.Complete(Stopwatch.GetElapsedTime(submitted, started).TotalMilliseconds,
                Stopwatch.GetElapsedTime(started).TotalMilliseconds, priority, failed);
            Interlocked.Decrement(ref _depth);
        }
    }

    private static Action CreateWork(string workload) => workload switch
    {
        "messages" => ParseMessage(),
        "collisions" => TraceProjectiles(),
        _ => static () => { }
    };

    private static Action ParseMessage()
    {
        var parser = new JsonMessageParser();
        return () => parser.Parse("""{"gameId":"load-lab","command":"FleetOrder","args":{"id":"fighter","action":"Movement"}}""");
    }

    private static Action TraceProjectiles()
    {
        var detector = new SegmentProjectileCollisionDetector();
        IGameItem target = new GameItem(new Dictionary<string, object>());
        var paths = Enumerable.Range(1, 32).Select(index => (target,
            new MovementSegment(new Vector(index, index % 3), new Vector(index - 1, index % 3)))).ToArray();
        var projectile = new MovementSegment(new Vector(0, 0), new Vector(35, 0));
        return () => detector.FirstHit(projectile, paths);
    }

    private sealed class BenchmarkErrors : IExceptionHandler
    {
        public void Handle(ICommand command, Exception exception) { }
    }

    private sealed class BenchmarkScope : IGameScope, IDisposable
    {
        public static readonly BenchmarkScope Instance = new();
        public IDisposable Enter() => this;
        public void Dispose() { }
    }

    private sealed class Operation(LoadWorker worker, long at, bool priority) : ICommand
    {
        public void Execute() => worker.Execute(at, priority);
    }
}
