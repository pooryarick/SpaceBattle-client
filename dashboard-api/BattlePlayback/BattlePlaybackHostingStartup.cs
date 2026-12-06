using SpaceBattle.Http;
using SpaceBattle.Lib;

[assembly: HostingStartup(typeof(SpaceBattle.Dashboard.BattlePlayback.BattlePlaybackHostingStartup))]

namespace SpaceBattle.Dashboard.BattlePlayback;

public sealed class BattlePlaybackHostingStartup : IHostingStartup
{
    public void Configure(IWebHostBuilder builder) => builder.ConfigureServices((_, services) =>
    {
        services.AddSingleton<BattleHistory>();
        services.AddSingleton(provider => GamePluginPackage.Prepare(BattleRecordingPlugin.Package,
            [new BattleRecordingPlugin(provider.GetRequiredService<BattleHistory>())]));
        services.AddSingleton<IHttpRouteModule, BattlePlaybackRoutes>();
    });
}
