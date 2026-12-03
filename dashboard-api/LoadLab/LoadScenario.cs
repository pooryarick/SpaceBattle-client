namespace SpaceBattle.Dashboard;

internal sealed record LoadScenario(string Workload = "messages", string Profile = "steady", string Queue = "priority",
    int DurationSeconds = 12, int Rate = 600, int Workers = 2, int Capacity = 128, int WorkMicroseconds = 0,
    double WaitBudgetMs = 20, double RejectionBudgetPct = 1)
{
    public Dictionary<string, string[]> Validate()
    {
        var errors = new Dictionary<string, string[]>();
        if (Workload is not ("inbox" or "messages" or "collisions")) errors[nameof(Workload)] = ["Неизвестный сценарий."];
        if (Profile is not ("steady" or "ramp" or "burst")) errors[nameof(Profile)] = ["Неизвестный профиль."];
        if (Queue is not ("fifo" or "priority")) errors[nameof(Queue)] = ["Неизвестный тип очереди."];
        if (DurationSeconds is < 2 or > 45) errors[nameof(DurationSeconds)] = ["От 2 до 45 секунд."];
        if (Rate is < 20 or > 2000) errors[nameof(Rate)] = ["От 20 до 2000 операций в секунду."];
        if (Workers is < 1 or > 4) errors[nameof(Workers)] = ["От 1 до 4 потоков."];
        if (Capacity is < 4 or > 512) errors[nameof(Capacity)] = ["От 4 до 512 операций на поток."];
        if (WorkMicroseconds is < 0 or > 1500) errors[nameof(WorkMicroseconds)] = ["От 0 до 1500 мкс."];
        if (!double.IsFinite(WaitBudgetMs) || WaitBudgetMs is < .1 or > 5000) errors[nameof(WaitBudgetMs)] = ["От 0,1 до 5000 мс."];
        if (!double.IsFinite(RejectionBudgetPct) || RejectionBudgetPct is < 0 or > 100) errors[nameof(RejectionBudgetPct)] = ["От 0 до 100 процентов."];
        return errors;
    }

    public int Target(double seconds)
    {
        var time = Math.Clamp(seconds, 0, DurationSeconds);
        var slice = time % 5;
        var demand = Profile switch
        {
            "ramp" => .2 * time + .4 * time * time / DurationSeconds,
            "burst" => 2 * Math.Floor(time / 5) + .25 * Math.Min(slice, 4) + Math.Max(0, slice - 4),
            _ => time
        };
        return (int)Math.Floor(Rate * demand);
    }
}
