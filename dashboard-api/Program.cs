namespace SpaceBattle.Dashboard;

internal static class Program
{
    public static void Main(string[] args)
    {
        // Keep the server entry point and its built-in hosting startup modules.
        var application = typeof(Http.Program).Assembly.GetName().Name!;
        var dashboard = typeof(DashboardHostingStartup).Assembly.GetName().Name!;
        var settings = new ConfigurationBuilder().AddEnvironmentVariables("ASPNETCORE_")
            .AddEnvironmentVariables("DOTNET_").AddCommandLine(args).Build();
        var modules = string.Join(';', settings[WebHostDefaults.HostingStartupAssembliesKey], dashboard).TrimStart(';');
        Http.Program.Main([.. args, "--applicationName", application, "--hostingStartupAssemblies", modules]);
    }
}
