using System.Net;
using System.Security.Cryptography;
using System.Text;
using SpaceBattle.Http;

[assembly: HostingStartup(typeof(SpaceBattle.Dashboard.DashboardHostingStartup))]

namespace SpaceBattle.Dashboard;

public sealed class DashboardHostingStartup : IHostingStartup
{
    public void Configure(IWebHostBuilder builder) => builder.ConfigureServices((context, services) =>
    {
        if (!context.Configuration.GetValue("Dashboard:Enabled", true)) return;
        services.AddSingleton(new DashboardAccess(context.Configuration["Dashboard:AccessKey"]));
        services.AddSingleton<DashboardMetrics>();
        services.AddHostedService<DashboardSampler>();
        services.AddSingleton<DashboardLoadLab>();
        services.AddHostedService(provider => provider.GetRequiredService<DashboardLoadLab>());
        services.AddSingleton<IHttpRouteModule, DashboardRoutes>();
    });
}

internal sealed class DashboardRoutes(DashboardMetrics metrics, DashboardAccess access) : IHttpRouteModule
{
    public void Map(WebApplication app)
    {
        var routes = (IEndpointRouteBuilder)app;
        app.Lifetime.ApplicationStarted.Register(() => metrics.Http.RegisterRoutes(
            routes.DataSources.SelectMany(source => source.Endpoints)
                .Where(endpoint => endpoint is RouteEndpoint { RoutePattern.RawText: { } path } &&
                    !path.StartsWith("/dashboard/", StringComparison.OrdinalIgnoreCase))));

        app.UseRouting();
        app.Use(async (context, next) =>
        {
            if (context.Request.Path.StartsWithSegments("/dashboard"))
            {
                if (access.Allow(context)) await next(context);
            }
            else if (metrics.Http.FindRoute(context) is { } index)
                await metrics.Http.Track(context, next, index);
            else
                await next(context);
        });

        var dashboard = app.MapGroup("/dashboard");
        dashboard.MapGet("/api", (int? minutes, string? epoch, long? after, long? until) =>
            Results.Json(metrics.Read(Math.Clamp(minutes ?? 5, 1, 60), epoch, Math.Max(0, after ?? 0), until)));
        LoadLabEndpoints.Map(dashboard);
    }
}

internal sealed class DashboardAccess
{
    private readonly byte[]? _keyHash;

    public DashboardAccess(string? accessKey)
    {
        if (!string.IsNullOrEmpty(accessKey))
            _keyHash = SHA256.HashData(Encoding.UTF8.GetBytes($"dashboard:{accessKey}"));
    }

    public bool Allow(HttpContext context)
    {
        context.Response.Headers.CacheControl = "no-store";
        var local = IsLocal(context);
        if (_keyHash is null ? !local : !local && !context.Request.IsHttps)
        {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            return false;
        }
        if (_keyHash is null || MatchesKey(context.Request.Headers.Authorization, _keyHash)) return true;

        context.Response.Headers.WWWAuthenticate = "Basic realm=\"SpaceBattle Dashboard\", charset=\"UTF-8\"";
        context.Response.StatusCode = StatusCodes.Status401Unauthorized;
        return false;
    }

    private static bool IsLocal(HttpContext context)
    {
        if (context.Connection.RemoteIpAddress is not { } address ||
            !IPAddress.IsLoopback(address.IsIPv4MappedToIPv6 ? address.MapToIPv4() : address)) return false;
        var host = context.Request.Host.Host;
        return string.Equals(host, "localhost", StringComparison.OrdinalIgnoreCase) ||
            IPAddress.TryParse(host.Trim('[', ']'), out var ip) && IPAddress.IsLoopback(ip);
    }

    private static bool MatchesKey(string? authorization, byte[] expectedHash)
    {
        if (authorization is null || !authorization.StartsWith("Basic ", StringComparison.OrdinalIgnoreCase)) return false;
        try
        {
            var presentedHash = SHA256.HashData(Convert.FromBase64String(authorization[6..]));
            return CryptographicOperations.FixedTimeEquals(presentedHash, expectedHash);
        }
        catch (FormatException) { return false; }
    }
}
