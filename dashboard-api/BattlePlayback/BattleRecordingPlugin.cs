using SpaceBattle.Lib;

namespace SpaceBattle.Dashboard.BattlePlayback;

[DependsOn("battle-v1")]
[DependsOn("battle-presentation-v1")]
internal sealed class BattleRecordingPlugin(BattleHistory history) : IGamePlugin
{
    public const string Package = "battle-replay-v1";
    private static readonly GamePluginService<Action> Capture = GamePluginService<Action>.Declare("Plugins.BattleReplay.Capture");
    internal static readonly GamePluginService<BattleAbortRequest> Abort =
        GamePluginService<BattleAbortRequest>.Declare("Plugins.BattleReplay.Abort");

    public void Configure(IGamePluginRegistration registration)
    {
        registration.RequireDependency(GameProjections.State.Key);
        registration.RegisterService(Abort, _ => new BattleAbortRequest());
        registration.RegisterService(Capture, services =>
        {
            var game = services.Resolve<string>(GamePluginDependencies.GameId);
            var participants = services.Resolve<IReadOnlyList<string>>(GamePluginDependencies.Participants);
            var project = services.Resolve<Func<PlayerIdentity, System.Text.Json.Nodes.JsonObject?>>(GameProjections.State.Key);
            var identity = new PlayerIdentity(participants[0], game, false);
            var recording = history.Open(game, participants);
            return () =>
            {
                if (project(identity) is { } frame) recording.Add(frame);
            };
        });
        registration.RegisterMacroStep(BattleMechanicDependencies.BeforeMovementMacro, "Plugins.BattleReplay.BeforeMovement",
            (services, _) => new CallbackCommand(() =>
            {
                if (services.Resolve<BattleAbortRequest>(Abort.Key).Requested)
                    services.Resolve<ICommand>(BattleMechanicDependencies.Draw).Execute();
                services.Resolve<Action>(Capture.Key)();
            }));
        registration.RegisterMacroStep(BattleMechanicDependencies.Tick, "Plugins.BattleReplay.EndOfTick", BuildCapture,
            "Plugins.Battle.ResolveOutcome", null);
    }

    private static ICommand BuildCapture(IGamePluginServices services, object[] _) =>
        new CallbackCommand(services.Resolve<Action>(Capture.Key));
}

internal sealed class BattleAbortRequest
{
    public bool Requested { get; set; }
}
