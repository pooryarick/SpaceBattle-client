param(
    [Parameter(Mandatory)][string]$ServerRoot,
    [ValidateRange(1024, 65535)][int]$Port = 5000,
    [ValidatePattern('^[A-Za-z0-9][A-Za-z0-9-]{0,79}$')][string]$Game = 'duel',
    [switch]$Dashboard,
    [switch]$NoBuild
)

$ErrorActionPreference = 'Stop'
$server = (Resolve-Path -LiteralPath $ServerRoot).Path
$serverProject = Join-Path $server 'SpaceBattle/SpaceBattle.Http'
$project = Join-Path $serverProject 'SpaceBattle.Http.csproj'
if (!(Test-Path -LiteralPath $project -PathType Leaf)) {
    throw 'Укажите корневую папку репозитория сервера SpaceBattle.'
}
if ($Dashboard) {
    $project = Join-Path $PSScriptRoot '../dashboard-api/SpaceBattle.Dashboard.csproj'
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
}
foreach ($account in @{ alice = 'p1'; bob = 'p2' }.GetEnumerator() | Sort-Object Name) {
    $login = $account.Key
    $player = $account.Value
    $password = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(12))
    $settings["PlayerTokenIssuance__Accounts__${login}__PlayerId"] = $player
    $settings["PlayerTokenIssuance__Accounts__${login}__PasswordHash"] = New-PasswordHash $password
    $settings["PlayerTokenIssuance__GamesByPlayer__${player}__0"] = $Game
    $settings["Server__Players__${player}__Commands__0"] = 'FleetOrder'
    $settings["Server__Players__${player}__Items__0"] = '*'
    Write-Host "$login · $player · $password"
}

$api = "http://127.0.0.1:$Port"
Write-Host "API $api · партия $Game"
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
        [Environment]::SetEnvironmentVariable($key, $previous[$key])
    }
}
