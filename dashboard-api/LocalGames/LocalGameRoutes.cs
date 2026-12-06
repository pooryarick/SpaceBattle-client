using System.Net;
using System.Net.Http.Headers;
using SpaceBattle.Http;
using SpaceBattle.Lib;

namespace SpaceBattle.Dashboard.LocalGames;

internal sealed class LocalGameRoutes(LocalGameAccess access) : IHttpRouteModule
{
    public void Map(WebApplication app)
    {
        if (!ReferenceEquals(app.Services.GetRequiredService<IPlayerGameAccess>(), access)) return;
        var routes = app.MapGroup("/local/games");
        routes.AddEndpointFilter(async (invocation, next) =>
        {
            var context = invocation.HttpContext;
            context.Response.Headers.CacheControl = "no-store";
            if (context.Connection.RemoteIpAddress is not { } address ||
                !IPAddress.IsLoopback(address.IsIPv4MappedToIPv6 ? address.MapToIPv4() : address))
                return Results.StatusCode(StatusCodes.Status403Forbidden);
            return await next(invocation);
        });
        routes.MapGet("", (HttpContext context, IServerApplication server) =>
            WithCreator(context, server.Tokens, _ => Results.NoContent()));
        routes.MapPost("", (NewGame request, HttpContext context, IServerApplication server,
            IGameRuleRooms rooms, IPlayerTokenIssuer tokens) =>
            WithCreator(context, server.Tokens, creator => Create(request.Opponent, creator, rooms, tokens)));
        routes.MapGet("/from-login", () => Results.NoContent());
        routes.MapPost("/from-login", CreateFromLogin);
    }

    private async Task<IResult> WithCreator(HttpContext context, IPlayerTokenValidator tokens, Func<string, IResult> run)
    {
        if (!AuthenticationHeaderValue.TryParse(context.Request.Headers.Authorization, out var header) ||
            !string.Equals(header.Scheme, "Bearer", StringComparison.OrdinalIgnoreCase) || header.Parameter is not { } token)
            return Results.Unauthorized();

        PlayerIdentity identity;
        try { identity = await tokens.Validate(token); }
        catch (UnauthorizedAccessException) { return Results.Unauthorized(); }
        return access.CanCreate(identity.PlayerId) ? run(identity.PlayerId) : Results.StatusCode(StatusCodes.Status403Forbidden);
    }

    private async Task<IResult> CreateFromLogin(NewGameFromLogin request, IPlayerCredentialVerifier credentials,
        IGameRuleRooms rooms, IPlayerTokenIssuer tokens, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.Login) || string.IsNullOrWhiteSpace(request.Password))
            return Results.BadRequest(new { error = "Введите логин и пароль." });

        var creator = await credentials.Verify(request.Login.Trim(), request.Password, cancellationToken);
        if (creator is null) return Results.Unauthorized();
        if (!access.CanCreate(creator)) return Results.StatusCode(StatusCodes.Status403Forbidden);

        cancellationToken.ThrowIfCancellationRequested();
        return Create(request.Opponent, creator, rooms, tokens);
    }

    private IResult Create(string? opponentId, string creator, IGameRuleRooms rooms, IPlayerTokenIssuer tokens)
    {
        if (opponentId?.Trim() is not { Length: > 0 } opponent || opponent == creator)
            return Results.BadRequest(new { error = "Укажите ID второго пилота." });
        if (!access.CanCreate(opponent))
            return Results.BadRequest(new { error = "Этот пилот не участвует в локальном стенде." });

        var id = $"duel-{Guid.NewGuid():N}";
        var token = tokens.Issue(creator, id);
        rooms.Create(id, creator, [creator, opponent]);
        access.GrantCreatedGame(id, creator, opponent);
        return Results.Created($"/games/{id}/rules", new { gameId = id, accessToken = token.AccessToken });
    }

    internal sealed record NewGame(string? Opponent);
    private sealed record NewGameFromLogin(string? Login, string? Password, string? Opponent);
}
