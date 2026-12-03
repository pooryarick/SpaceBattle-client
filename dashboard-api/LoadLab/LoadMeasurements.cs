namespace SpaceBattle.Dashboard;

internal sealed record LoadLatency(double? P50, double? P95, double? P99);
internal sealed record LoadTotals(int Offered, int Accepted, int Completed, int Rejected, int Failed, int PeakDepth,
    LoadLatency Wait, LoadLatency Work, LoadLatency PriorityWait)
{
    public double RejectionPct => Offered == 0 ? 0 : 100d * Rejected / Offered;
}

internal sealed record LoadPoint(double ElapsedSeconds, double Seconds, bool Draining, int Depth, LoadTotals Counts);

internal sealed class LoadMeasurements
{
    private readonly object _gate = new();
    private readonly Counters _total = new();
    private Counters _interval = new();
    private int _depth;

    public bool Admit(int depth, int capacity)
    {
        lock (_gate)
        {
            var accepted = depth <= capacity;
            _total.Admit(accepted);
            _interval.Admit(accepted);
            if (accepted)
            {
                _depth++;
                _total.PeakDepth = Math.Max(_total.PeakDepth, _depth);
                _interval.PeakDepth = Math.Max(_interval.PeakDepth, _depth);
            }
            return accepted;
        }
    }

    public void RejectQueued()
    {
        lock (_gate)
        {
            _depth--;
            _total.Accepted--;
            _total.Rejected++;
            _interval.Accepted--;
            _interval.Rejected++;
        }
    }

    public void Complete(double waitMs, double workMs, bool priority, bool failed)
    {
        lock (_gate)
        {
            _depth--;
            _total.Complete(waitMs, workMs, priority, failed);
            _interval.Complete(waitMs, workMs, priority, failed);
        }
    }

    public (LoadTotals Totals, LoadPoint Point) Take(double elapsed, double seconds, bool draining)
    {
        lock (_gate)
        {
            var reading = (_total.Read(), new LoadPoint(elapsed, seconds, draining, _depth, _interval.Read()));
            _interval = new Counters { PeakDepth = _depth };
            return reading;
        }
    }

    public static LoadTotals Empty() => new Counters().Read();

    private sealed class Counters
    {
        public int Offered;
        public int Accepted;
        public int Rejected;
        public int Completed;
        public int Failed;
        public int PeakDepth;
        private readonly Histogram _wait = new();
        private readonly Histogram _work = new();
        private readonly Histogram _priorityWait = new();

        public void Admit(bool accepted)
        {
            Offered++;
            if (accepted) Accepted++;
            else Rejected++;
        }

        public void Complete(double wait, double work, bool priority, bool failed)
        {
            Completed++;
            if (failed) Failed++;
            _wait.Add(wait);
            _work.Add(work);
            if (priority) _priorityWait.Add(wait);
        }

        public LoadTotals Read() => new(Offered, Accepted, Completed, Rejected, Failed, PeakDepth,
            _wait.Read(), _work.Read(), _priorityWait.Read());
    }

    private sealed class Histogram
    {
        private static readonly double[] Limits =
            [.002, .005, .01, .025, .05, .1, .2, .35, .5, .75, 1, 1.5, 2, 3, 5, 8, 12, 20, 35, 50, 75, 100, 150,
                250, 400, 600, 900, 1300, 2000, 3000, 5000, 10000];
        private readonly int[] _counts = new int[Limits.Length + 1];
        private int _size;
        private double _max;

        public void Add(double milliseconds)
        {
            var index = Array.BinarySearch(Limits, milliseconds);
            _counts[index < 0 ? ~index : index]++;
            _size++;
            _max = Math.Max(_max, milliseconds);
        }

        public LoadLatency Read() => new(Percentile(.50), Percentile(.95), Percentile(.99));

        private double? Percentile(double fraction)
        {
            if (_size == 0) return null;
            var rank = (int)Math.Ceiling(_size * fraction);
            for (var index = 0; index < Limits.Length; index++)
            {
                rank -= _counts[index];
                if (rank <= 0) return Math.Min(_max, Limits[index]);
            }
            return _max;
        }
    }
}
