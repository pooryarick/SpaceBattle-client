using System.Collections.Concurrent;
using SpaceBattle.Lib;

namespace SpaceBattle.Dashboard.LocalGames;

internal sealed class LocalGameAccess(IReadOnlyDictionary<string, string[]> configured, IEnumerable<string> localPlayers)
    : IPlayerGameAccess
{
    private readonly Dictionary<string, HashSet<string>> _configured = configured.ToDictionary(
        pair => pair.Key, pair => pair.Value.ToHashSet(StringComparer.Ordinal), StringComparer.Ordinal);
    private readonly HashSet<string> _localPlayers = localPlayers.ToHashSet(StringComparer.Ordinal);
    private readonly ConcurrentDictionary<string, (string First, string Second)> _created = new(StringComparer.Ordinal);

    public bool CanCreate(string player) => _localPlayers.Contains(player);

    public void GrantCreatedGame(string id, string first, string second)
    {
        if (!_created.TryAdd(id, (first, second)))
            throw new InvalidOperationException("The generated game ID already exists.");
    }

    public ValueTask<bool> Allows(string playerId, string gameId, CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        return ValueTask.FromResult(
            _configured.TryGetValue(playerId, out var games) && games.Contains(gameId) ||
            _created.TryGetValue(gameId, out var pilots) && (pilots.First == playerId || pilots.Second == playerId));
    }
}
