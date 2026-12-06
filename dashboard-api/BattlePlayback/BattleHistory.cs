using System.Diagnostics;
using System.Text;
using System.Text.Json.Nodes;

namespace SpaceBattle.Dashboard.BattlePlayback;

internal sealed class BattleHistory
{
    private const int GameLimit = 12;
    private readonly Dictionary<string, Recording> _games = new(StringComparer.Ordinal);
    private readonly object _gate = new();

    public Recording Open(string gameId, IReadOnlyList<string> players)
    {
        lock (_gate)
        {
            if (_games.Count >= GameLimit && !_games.ContainsKey(gameId))
            {
                var oldest = _games.MinBy(entry => entry.Value.LastUpdate).Key;
                _games.Remove(oldest);
            }
            return _games[gameId] = new Recording(players);
        }
    }

    public Recording? Find(string gameId)
    {
        lock (_gate) return _games.GetValueOrDefault(gameId);
    }

    internal sealed class Recording(IReadOnlyList<string> players)
    {
        private const int FrameLimit = 1200;
        private const int ByteLimit = 5 * 1024 * 1024;
        private readonly object _gate = new();
        private readonly Queue<Entry> _frames = new();
        private readonly long _started = Stopwatch.GetTimestamp();
        private Entry? _last;
        private int _bytes;
        public long LastUpdate => Volatile.Read(ref _last)?.Timestamp ?? _started;
        public bool Allows(string player) => players.Contains(player, StringComparer.Ordinal);

        public void Add(JsonObject frame)
        {
            lock (_gate)
            {
                if (_last is { } last && JsonNode.DeepEquals(last.Frame, frame)) return;
                var size = Encoding.UTF8.GetByteCount(frame.ToJsonString()) + 64;
                if (size > ByteLimit) return;
                var at = Math.Max((long)Stopwatch.GetElapsedTime(_started).TotalMilliseconds, (_last?.At ?? -1) + 1);
                var entry = new Entry((_last?.Step ?? 0) + 1, at, frame, size, Stopwatch.GetTimestamp());
                while (_frames.Count == FrameLimit || _bytes + size > ByteLimit)
                    _bytes -= _frames.Dequeue().Size;
                _frames.Enqueue(entry);
                _bytes += size;
                Volatile.Write(ref _last, entry);
            }
        }

        public object Read(long after)
        {
            lock (_gate)
                return new
                {
                    truncated = _frames.TryPeek(out var first) && first.Step > after + 1,
                    frames = _frames.Where(entry => entry.Step > after)
                        .Select(entry => new { entry.Step, entry.At, entry.Frame }).ToArray()
                };
        }

        private sealed record Entry(long Step, long At, JsonObject Frame, int Size, long Timestamp);
    }
}
