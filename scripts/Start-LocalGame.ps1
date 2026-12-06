param(
    [Parameter(Mandatory)][string]$ServerRoot,
    [ValidateRange(1024, 65535)][int]$Port = 5000,
    [System.Net.IPAddress]$ListenAddress = [System.Net.IPAddress]::Loopback,
    [switch]$Https,
    [ValidateNotNullOrEmpty()]
    [ValidatePattern('^[A-Za-z0-9][A-Za-z0-9-]{0,79}$')][string[]]$Game = @('duel', 'duel-2', 'duel-3'),
    [TimeSpan]$TurnInterval = '00:00:00.250',
    [switch]$Dashboard,
    [switch]$NoBuild
)

$ErrorActionPreference = 'Stop'
if (-not [System.Net.IPAddress]::IsLoopback($ListenAddress) -and -not $Https) {
    throw 'Для приёма соединений с другого устройства запустите HTTPS и настройте сертификат сервера.'
}
if (!$PSBoundParameters.ContainsKey('TurnInterval') -and $env:PlayerPrograms__Automatic__TurnInterval) {
    $TurnInterval = [TimeSpan]::Parse($env:PlayerPrograms__Automatic__TurnInterval)
}
if ($TurnInterval -le [TimeSpan]::Zero) { throw 'Пауза между раундами должна быть больше нуля.' }
$server = (Resolve-Path -LiteralPath $ServerRoot).Path
$serverProject = Join-Path $server 'SpaceBattle/SpaceBattle.Http'
if (!(Test-Path -LiteralPath (Join-Path $serverProject 'SpaceBattle.Http.csproj') -PathType Leaf)) {
    throw 'Укажите корневую папку репозитория сервера SpaceBattle.'
}
$project = Join-Path $PSScriptRoot '../dashboard-api/SpaceBattle.Dashboard.csproj'
$plugins = Join-Path $server 'SpaceBattle/Plugins'
$libraries = Join-Path $plugins 'PluginLibraries.slnx'
if (!(Test-Path -LiteralPath $libraries -PathType Leaf)) {
    throw 'В репозитории сервера отсутствует актуальное решение игровых плагинов.'
}
if (!$NoBuild) {
    dotnet build $libraries -c Release
    if ($LASTEXITCODE -ne 0) { throw "Сборка игровых плагинов завершилась с кодом $LASTEXITCODE." }
}

function Get-BattlePluginPath([string]$Assembly) {
    $path = Join-Path $plugins "$Assembly/bin/Release/net10.0/$Assembly.dll"
    if (!(Test-Path -LiteralPath $path -PathType Leaf)) {
        throw "Не найдена сборка $Assembly. Запустите скрипт без -NoBuild."
    }
    return $path
}

function New-PasswordHash([string]$Password) {
    $salt = [Security.Cryptography.RandomNumberGenerator]::GetBytes(16)
    $hash = [Security.Cryptography.Rfc2898DeriveBytes]::Pbkdf2(
        $Password, $salt, 600000, [Security.Cryptography.HashAlgorithmName]::SHA256, 32)
    [Convert]::ToBase64String([byte[]]($salt + $hash))
}

# Keep launch configuration in this process and restore it if invoked interactively.
$store = Join-Path ([IO.Path]::GetTempPath()) "spacebattle-local-$([Guid]::NewGuid().ToString('N')).json"
$settings = @{
    SpaceBattleServerRoot = $server
    Server__JwtSecret = [Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
    Server__RestoreOnStart = 'false'
    Server__SnapshotOnStop = 'false'
    Server__BattleResultsPath = $store
    Dashboard__Enabled = $Dashboard.IsPresent.ToString().ToLowerInvariant()
    LocalGames__Enabled = 'true'
    PlayerPrograms__Automatic__Only = 'true'
    PlayerPrograms__Automatic__TurnInterval = $TurnInterval.ToString('c')
    LocalGames__Players__0 = 'p1'
    LocalGames__Players__1 = 'p2'
    Server__GamePlugins__SharedAssemblies__BattleContracts = Get-BattlePluginPath 'BattleContracts'
    Server__HostPlugins__Programs = Get-BattlePluginPath 'AutomaticProgramBattleHost'
}
$packages = @{
    'battle-v1' = 'BattleRulesPlugin'
    'battle-presentation-v1' = 'BattlePresentationPlugin'
    'movement-v1' = 'MovementPlugin'
    'single-step-v1' = 'SingleStepPathsPlugin'
    'rotation-v1' = 'RotationPlugin'
    'shooting-v1' = 'ShootingPlugin'
    'refuel-v1' = 'RefuelPlugin'
    'damage-v1' = 'DamagePlugin'
    'collisions-v1' = 'CollisionPlugin'
    'battle-limits-v1' = 'BattleLimitsPlugin'
    'starting-fleet-v1' = 'StartingFleetPlugin'
    'meteors-v1' = 'MeteorsPlugin'
}
foreach ($package in $packages.GetEnumerator()) {
    $settings["Server__GamePlugins__Packages__$($package.Key)"] = Get-BattlePluginPath $package.Value
}
foreach ($account in @{ alice = 'p1'; bob = 'p2' }.GetEnumerator() | Sort-Object Name) {
    $login = $account.Key
    $player = $account.Value
    $password = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(12))
    $settings["PlayerTokenIssuance__Accounts__${login}__PlayerId"] = $player
    $settings["PlayerTokenIssuance__Accounts__${login}__PasswordHash"] = New-PasswordHash $password
    for ($index = 0; $index -lt $Game.Length; $index++) {
        $settings["PlayerTokenIssuance__GamesByPlayer__${player}__$index"] = $Game[$index]
    }
    $settings["Server__Players__${player}__Commands__0"] = 'FleetOrder'
    $settings["Server__Players__${player}__Items__0"] = '*'
    Write-Host "$login · $player · $password"
}

$scheme = if ($Https) { 'https' } else { 'http' }
$api = [UriBuilder]::new($scheme, $ListenAddress.ToString(), $Port).Uri.GetLeftPart([UriPartial]::Authority)
Write-Host "API $api · партии $($Game -join ', ')"
$arguments = @('run', '-c', 'Release', '--project', $project, '--no-launch-profile')
if ($NoBuild) { $arguments += '--no-build' }
$previous = @{}
try {
    foreach ($key in $settings.Keys) {
        $previous[$key] = [Environment]::GetEnvironmentVariable($key)
        [Environment]::SetEnvironmentVariable($key, $settings[$key])
    }
    dotnet @arguments -- --urls $api --contentRoot $serverProject
    if ($LASTEXITCODE -ne 0) { throw "Сервер завершился с кодом $LASTEXITCODE." }
} finally {
    foreach ($key in $previous.Keys) {
        if ($null -eq $previous[$key]) {
            [Environment]::SetEnvironmentVariable($key, [NullString]::Value)
        } else {
            [Environment]::SetEnvironmentVariable($key, $previous[$key])
        }
    }
}
