using SpaceBattle.Http;
using SpaceBattle.Lib;

namespace SpaceBattle.Dashboard.BattlePlayback;

internal sealed class BattlePlaybackRoutes(BattleHistory history) : IHttpRouteModule
{
    public void Map(WebApplication app)
    {
        app.MapGet("/games/{id}/replay", (string id, long? after, HttpContext context, IServerApplication server) =>
            WithPlayer(id, context, server, player =>
            {
                var recording = history.Find(id);
                IResult result = recording is null ? Results.NotFound() : recording.Allows(player.PlayerId)
                    ? Results.Ok(recording.Read(Math.Clamp(after ?? 0, 0, long.MaxValue - 1)))
                    : Results.StatusCode(StatusCodes.Status403Forbidden);
                return Task.FromResult(result);
            }));
        app.MapPost("/games/{id}/abort", (string id, HttpContext context, IServerApplication server) =>
            WithPlayer(id, context, server, async player =>
            {
                var host = server.Runtime.Games.FirstOrDefault(game => game.Id == id);
                if (host is null) return Results.NotFound();
                IResult result = Results.Conflict(new { error = "Бой уже завершён или временно недоступен." });
                await host.Execute(() =>
                {
                    if (host.State != GameHostState.Running) return;
                    result = Abort(player);
                }).WaitAsync(context.RequestAborted);
                return result;
            }));
    }

    private static IResult Abort(PlayerIdentity player)
    {
        if (!ScopeExecution.TryResolve<IReadOnlyList<string>>(GamePluginDependencies.Participants, out var participants)
            || !participants.Contains(player.PlayerId, StringComparer.Ordinal))
            return Results.StatusCode(StatusCodes.Status403Forbidden);
        if (!ScopeExecution.TryResolve<Func<BattleOutcome?>>(BattleMechanicDependencies.Outcome.Key, out var outcome)
            || !ScopeExecution.TryResolve<BattleAbortRequest>(BattleRecordingPlugin.Abort.Key, out var request))
            return Results.NotFound();
        if (outcome() is not { HasStarted: true, IsFinished: false })
            return Results.Conflict(new { error = "Прервать можно только активный бой." });
        request.Requested = true;
        return Results.Accepted();
    }

    private static async Task<IResult> WithPlayer(string id, HttpContext context, IServerApplication server,
        Func<PlayerIdentity, Task<IResult>> action)
    {
        context.Response.Headers.CacheControl = "no-store";
        var player = await PlayerRequestAuthentication.Authenticate(context, server.Tokens);
        if (player is null) return Results.Unauthorized();
        if (player.GameId != id) return Results.StatusCode(StatusCodes.Status403Forbidden);
        try { return await action(player); }
        catch (ServerOverloadedException) { return Results.StatusCode(StatusCodes.Status503ServiceUnavailable); }
    }
}
