using System.Diagnostics;

namespace SpaceBattle.Dashboard;

internal sealed class HttpInterval
{
    public long Completed { get; private set; }
    public long Success { get; private set; }
    public long ClientErrors { get; private set; }
    public long ServerErrors { get; private set; }
    public long Unavailable { get; private set; }
    public long Cancelled { get; private set; }
    public double TotalMs { get; private set; }
    public double MaxMs { get; private set; }
    public long[] Histogram { get; } = new long[HttpMeasurements.BucketLimitsMs.Length + 1];

    public void Record(int status, bool cancelled, double duration)
    {
        if (cancelled)
        {
            Cancelled++;
            return;
        }
        var bucket = Array.BinarySearch(HttpMeasurements.BucketLimitsMs, duration);
        Histogram[bucket < 0 ? ~bucket : bucket]++;
        Completed++;
        if (status is >= 200 and < 300) Success++;
        if (status is >= 400 and < 500) ClientErrors++;
        if (status is >= 500 and < 600) ServerErrors++;
        if (status == StatusCodes.Status503ServiceUnavailable) Unavailable++;
        TotalMs += duration;
        MaxMs = Math.Max(MaxMs, duration);
    }
}

internal sealed class HttpMeasurements
{
    public static readonly double[] BucketLimitsMs =
        [0.1, 0.25, 0.5, 1, 2, 3, 5, 8, 12, 20, 30, 50, 80, 125, 200, 350, 500, 750, 1000, 2000, 5000, 15000, 60000];

    private readonly object _gate = new();
    private Dictionary<string, Dictionary<string, int>> _indices = new(StringComparer.Ordinal);
    private HttpInterval?[] _intervals = [];
    private int _inFlight;

    public int InFlight => Volatile.Read(ref _inFlight);
    public string[] Routes { get; private set; } = [];

    public void RegisterRoutes(IEnumerable<Endpoint> endpoints)
    {
        var routes = endpoints.OfType<RouteEndpoint>()
            .Where(endpoint => endpoint.RoutePattern.RawText is not null)
            .SelectMany(endpoint => (endpoint.Metadata.GetMetadata<IHttpMethodMetadata>()?.HttpMethods ?? [])
                .Select(method => (Pattern: endpoint.RoutePattern.RawText!, Method: method.ToUpperInvariant())))
            .Distinct().OrderBy(route => route.Pattern, StringComparer.Ordinal)
            .ThenBy(route => route.Method, StringComparer.Ordinal).ToArray();
        var labels = routes.Select(route => $"{route.Method} {route.Pattern}").ToArray();
        var indices = routes.Select((route, index) => (route.Pattern, route.Method, Index: index))
            .GroupBy(route => route.Pattern, StringComparer.Ordinal)
            .ToDictionary(group => group.Key,
                group => group.ToDictionary(route => route.Method, route => route.Index, StringComparer.OrdinalIgnoreCase),
                StringComparer.Ordinal);
        lock (_gate)
        {
            Routes = labels;
            _intervals = new HttpInterval?[labels.Length];
            Volatile.Write(ref _indices, indices);
        }
    }

    public int? FindRoute(HttpContext context) =>
        context.GetEndpoint() is RouteEndpoint { RoutePattern.RawText: { } pattern }
        && Volatile.Read(ref _indices).TryGetValue(pattern, out var methods)
        && methods.TryGetValue(context.Request.Method, out var index) ? index : null;

    public async Task Track(HttpContext context, RequestDelegate next, int index)
    {
        Interlocked.Increment(ref _inFlight);
        var start = Stopwatch.GetTimestamp();
        var status = StatusCodes.Status500InternalServerError;
        var cancelled = false;
        try
        {
            await next(context);
            status = context.Response.StatusCode;
            cancelled = context.RequestAborted.IsCancellationRequested && !context.Response.HasStarted;
        }
        catch (OperationCanceledException) when (context.RequestAborted.IsCancellationRequested)
        {
            cancelled = true;
            throw;
        }
        finally
        {
            Record(index, status, cancelled, Stopwatch.GetElapsedTime(start).TotalMilliseconds);
            Interlocked.Decrement(ref _inFlight);
        }
    }

    public HttpInterval?[] TakeInterval()
    {
        lock (_gate)
        {
            var completed = _intervals;
            _intervals = new HttpInterval?[Routes.Length];
            return completed;
        }
    }

    private void Record(int index, int status, bool cancelled, double duration)
    {
        lock (_gate)
            (_intervals[index] ??= new HttpInterval()).Record(status, cancelled, duration);
    }
}
