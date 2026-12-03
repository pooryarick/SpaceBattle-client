using Microsoft.Extensions.DependencyInjection.Extensions;
using SpaceBattle.Http;
using SpaceBattle.Lib;

[assembly: HostingStartup(typeof(SpaceBattle.Dashboard.LocalGames.LocalGamesHostingStartup))]

namespace SpaceBattle.Dashboard.LocalGames;

public sealed class LocalGamesHostingStartup : IHostingStartup
{
    public void Configure(IWebHostBuilder builder) => builder.ConfigureServices((context, services) =>
    {
        var local = context.Configuration.GetSection("LocalGames");
        if (!local.GetValue<bool>("Enabled")) return;

        services.TryAddSingleton(_ => new LocalGameAccess(
            context.Configuration.GetSection("PlayerTokenIssuance:GamesByPlayer").Get<Dictionary<string, string[]>>() ?? [],
            local.GetSection("Players").Get<string[]>() ?? []));
        services.TryAddSingleton<IPlayerGameAccess>(provider => provider.GetRequiredService<LocalGameAccess>());
        services.AddSingleton<IHttpRouteModule, LocalGameRoutes>();
    });
}
