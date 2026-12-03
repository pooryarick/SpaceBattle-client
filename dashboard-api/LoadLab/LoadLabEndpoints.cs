using System.Text.Json;

namespace SpaceBattle.Dashboard;

internal static class LoadLabEndpoints
{
    private const int MaxBody = 4096;
    private static readonly JsonSerializerOptions Serializer = new(JsonSerializerDefaults.Web);

    public static void Map(RouteGroupBuilder dashboard)
    {
        var runs = dashboard.MapGroup("/lab/runs");
        runs.MapGet("/", (DashboardLoadLab lab) => Results.Ok(lab.History()));
        runs.MapGet("/{id:guid}", (Guid id, DashboardLoadLab lab) => lab.Find(id) is { } run
            ? Results.Ok(run.Details()) : Results.NotFound());
        runs.MapPost("/", Start);
        runs.MapPost("/{id:guid}/stop", (Guid id, HttpContext context, DashboardLoadLab lab) =>
        {
            if (!FromDashboard(context)) return Results.StatusCode(StatusCodes.Status403Forbidden);
            if (lab.Find(id) is not { } run) return Results.NotFound();
            return run.RequestStop() ? Results.Ok(run.Summary()) : Results.Conflict(new { error = "Прогон уже остановлен или завершён." });
        });
    }

    private static async Task<IResult> Start(HttpContext context, DashboardLoadLab lab)
    {
        if (!FromDashboard(context)) return Results.StatusCode(StatusCodes.Status403Forbidden);
        if (!context.Request.HasJsonContentType()) return Results.StatusCode(StatusCodes.Status415UnsupportedMediaType);
        if (context.Request.ContentLength is > MaxBody) return Results.StatusCode(StatusCodes.Status413PayloadTooLarge);
        LoadScenario? scenario;
        try
        {
            var body = new byte[MaxBody + 1];
            var size = await context.Request.Body.ReadAtLeastAsync(body, body.Length, false, context.RequestAborted);
            if (size > MaxBody) return Results.StatusCode(StatusCodes.Status413PayloadTooLarge);
            scenario = JsonSerializer.Deserialize<LoadScenario>(body.AsSpan(0, size), Serializer);
        }
        catch (JsonException) { return Results.BadRequest(new { error = "Некорректные параметры прогона." }); }
        catch (BadHttpRequestException error) { return Results.StatusCode(error.StatusCode); }
        if (scenario is null) return Results.BadRequest(new { error = "Укажите параметры прогона." });
        var errors = scenario.Validate();
        if (errors.Count > 0) return Results.ValidationProblem(errors);
        if (lab.Start(scenario) is not { } run) return Results.Conflict(new { error = "Один прогон уже выполняется." });
        return Results.Accepted($"{context.Request.PathBase}/dashboard/lab/runs/{run.Id}", run);
    }

    private static bool FromDashboard(HttpContext context) => context.Request.Headers["X-SpaceBattle-Lab"] == "1";
}
