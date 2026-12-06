using System.Text;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;
using SpaceBattle.Lib;

[assembly: HostingStartup(typeof(SpaceBattle.Dashboard.PlayerSessionHostingStartup))]

namespace SpaceBattle.Dashboard;

public sealed class PlayerSessionHostingStartup : IHostingStartup
{
    public void Configure(IWebHostBuilder builder) => builder.ConfigureServices((context, services) =>
    {
        var lifetime = context.Configuration.GetValue("PlayerTokenIssuance:Lifetime", TimeSpan.FromHours(1));
        if (lifetime < TimeSpan.FromSeconds(1) || lifetime > TimeSpan.FromDays(1))
            throw new ArgumentOutOfRangeException(nameof(lifetime));
        services.AddSingleton<IPlayerTokenIssuer>(provider => new PlayerSessionIssuer(
            provider.GetRequiredService<ServerOptions>(), provider.GetRequiredService<TimeProvider>(), (int)lifetime.TotalSeconds));
    });
}

internal sealed class PlayerSessionIssuer(ServerOptions options, TimeProvider clock, int lifetime) : IPlayerTokenIssuer
{
    private readonly JsonWebTokenHandler _handler = new();
    private readonly SigningCredentials _signing = new(new SymmetricSecurityKey(Encoding.UTF8.GetBytes(options.JwtSecret)),
        SecurityAlgorithms.HmacSha256);

    public IssuedPlayerToken Issue(string playerId, string gameId)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(playerId);
        ArgumentException.ThrowIfNullOrWhiteSpace(gameId);
        var now = clock.GetUtcNow().UtcDateTime;
        var token = _handler.CreateToken(new SecurityTokenDescriptor
        {
            Issuer = options.JwtIssuer,
            Audience = options.JwtAudience,
            IssuedAt = now,
            NotBefore = now,
            Expires = now.AddSeconds(lifetime),
            SigningCredentials = _signing,
            Claims = new Dictionary<string, object> { ["sub"] = playerId, ["game"] = gameId }
        });
        return new IssuedPlayerToken(token, lifetime);
    }
}
