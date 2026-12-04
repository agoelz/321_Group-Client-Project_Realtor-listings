#requires -Version 5.1
[CmdletBinding()]
param([switch]$Start)

$ErrorActionPreference = 'Stop'
$project = Join-Path $PSScriptRoot 'API/API.csproj'

function Read-SecretValue([string]$Prompt) {
    $secure = Read-Host $Prompt -AsSecureString
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer) }
    finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
        $secure.Dispose()
    }
}

function Invoke-Dotnet([string[]]$Arguments) {
    & dotnet @Arguments
    if ($LASTEXITCODE -ne 0) { throw "dotnet $($Arguments[0]) failed. Fix the error above, then run setup again." }
}

function Read-Default([string]$Prompt, [string]$Default) {
    $answer = Read-Host "$Prompt [$Default]"
    if ([string]::IsNullOrWhiteSpace($answer)) { return $Default }
    return $answer.Trim()
}

function Read-Choice([string]$Prompt, [string]$Default, [string[]]$Choices) {
    do {
        $answer = (Read-Default $Prompt $Default).ToUpperInvariant()
        if ($Choices -contains $answer) { return $answer }
        Write-Host "Enter one of: $($Choices -join ', ')."
    } while ($true)
}

function Read-SqlName([string]$Prompt, [string]$Default) {
    do {
        $answer = Read-Default $Prompt $Default
        if ($answer -match '^[A-Za-z0-9_]{1,32}$') { return $answer }
        Write-Host 'Use 1-32 letters, numbers, or underscores for this guided setup.'
    } while ($true)
}

try {
    if (-not (Get-Command dotnet -ErrorAction SilentlyContinue)) {
        throw 'Install the .NET 10 SDK, reopen this terminal, and run setup again.'
    }
    $sdks = & dotnet --list-sdks
    if ($LASTEXITCODE -ne 0 -or -not ($sdks -match '^10\.')) {
        throw 'The .NET 10 SDK is required. Install it, reopen this terminal, and run setup again.'
    }

    Write-Host "`nT-Town Rentals setup"
    Write-Host 'Passwords and API keys are hidden while typing. Settings are saved in .NET user-secrets outside this repository.'
    Write-Host 'User-secrets are local development storage, not an encrypted vault.'
    Write-Host 'Install MySQL Server 8.0 or newer and start its service for persistent storage.'
    Write-Host 'MySQL Workbench is a database client; installing it alone does not install the server.'
    Write-Host 'Without MySQL, accounts and listings disappear when the API stops.'

    $settings = @{}
    $mode = Read-Choice 'Database: C = configure MySQL, K = keep saved setting, M = use memory' 'C' @('C', 'K', 'M')
    if ($mode -eq 'M') { $settings['ConnectionStrings:RentalDb'] = '' }
    if ($mode -eq 'C') {
        $server = Read-Default 'MySQL server hostname or IP' 'localhost'
        do {
            $portText = Read-Default 'MySQL port' '3306'
            $portNumber = 0
            $validPort = [int]::TryParse($portText, [ref]$portNumber) -and $portNumber -ge 1 -and $portNumber -le 65535
            if (-not $validPort) { Write-Host 'Enter a port between 1 and 65535.' }
        } while (-not $validPort)
        $database = Read-SqlName 'Database name' 'rental_booking'
        $username = Read-SqlName 'MySQL username (use root to reuse your local administrator account)' 'rental_app'
        $newUser = Read-Choice 'Create a NEW MySQL account? Y = new account, N = use an existing account/password' 'N' @('Y', 'N')
        Write-Host "`nPrepare MySQL before continuing:"
        Write-Host '1. Open MySQL Workbench, connect to the server above as root (or another administrator), and open a SQL query tab.'
        Write-Host '   Use your existing administrator password. This is separate from a new app-user password.'
        Write-Host '   Alternatively, open another terminal and run mysql --host=YOUR_HOST --port=YOUR_PORT --user=root --password'
        Write-Host '   Replace YOUR_HOST and YOUR_PORT with the values you just entered. If mysql is not recognized, use Workbench.'
        Write-Host '2. Run SELECT VERSION(), @@port; to confirm the server and port.'
        Write-Host '3. Run the SQL below. If using an existing database/account, it must be the one intended for this project.'
        Write-Host '   The account host below is localhost for an API running on the MySQL machine.'
        Write-Host '   For a remote database, have its administrator grant access for the API machine instead.'
        Write-Host "`nCREATE DATABASE IF NOT EXISTS ``$database`` CHARACTER SET utf8mb4;"
        if ($newUser -eq 'Y') {
            Write-Host "CREATE USER '$username'@'localhost' IDENTIFIED BY 'REPLACE_WITH_NEW_PASSWORD';"
        }
        Write-Host "GRANT ALL PRIVILEGES ON ``$database``.* TO '$username'@'localhost';"
        Write-Host "`nIn Workbench, select these statements and click the lightning bolt to execute."
        if ($newUser -eq 'Y') {
            Write-Host 'Replace REPLACE_WITH_NEW_PASSWORD in the SQL with your chosen app password before executing.'
            Write-Host 'Use a password without single quotes or backslashes for this SQL template.'
            Write-Host 'If CREATE USER says the account already exists, reuse its existing password; do not drop the account.'
        }
        Write-Host 'Existing accounts (including root) keep their current password. Do not run CREATE USER for an existing account.'
        Write-Host 'Do not run database/001_create_realtor_listings.sql. The API creates its tables through migrations at startup.'
        Write-Host 'If a statement fails, resolve the error in MySQL before continuing. These SQL statements are not executed by the wizard.'
        [void](Read-Choice 'Enter Y after the database and account are ready (Ctrl+C to stop)' 'N' @('Y'))
        $password = Read-SecretValue "Password for MySQL user $username (the existing password, or the one used in CREATE USER)"
        # The framework builder quotes values containing semicolons, quotes, or spaces.
        Add-Type -AssemblyName System.Data
        $connection = New-Object System.Data.Common.DbConnectionStringBuilder
        $connection['Server'] = $server
        $connection['Port'] = [string]$portNumber
        $connection['Database'] = $database
        $connection['User ID'] = $username
        $connection['Password'] = $password
        $settings['ConnectionStrings:RentalDb'] = $connection.ConnectionString
        $connection.Clear()
        $password = $null
        Write-Host 'Connection string constructed (password not displayed).'
    }

    Write-Host "`nAPI keys: Enter keeps an existing key (or skips it on a new machine); a single - disables it."
    Write-Host 'OpenAI: sign in at platform.openai.com, create an API key, and ensure the API account has credits/access.'
    Write-Host 'Geoapify: create a project at myprojects.geoapify.com and copy its API key.'
    Write-Host 'Without these keys, regular search and manual address entry still work.'
    $prompts = [ordered]@{
        'OpenAI:ApiKey' = 'OpenAI API key (enables AI rental search)'
        'Geoapify:ApiKey' = 'Geoapify API key (required for address suggestions)'
    }
    foreach ($key in $prompts.Keys) {
        $value = Read-SecretValue $prompts[$key]
        if ($value -eq '-') { $settings[$key] = '' }
        elseif (-not [string]::IsNullOrWhiteSpace($value)) { $settings[$key] = $value.Trim() }
        $value = $null
    }
    foreach ($key in @('ConnectionStrings:RentalDb', 'OpenAI:ApiKey', 'Geoapify:ApiKey')) {
        $environmentName = $key.Replace(':', '__')
        if ([Environment]::GetEnvironmentVariable($environmentName)) {
            Write-Warning "$environmentName is set in this terminal and overrides the saved setting."
        }
    }

    if ($settings.Count -gt 0) {
        # Feed JSON over stdin: secrets never appear in command arguments or temporary files.
        $settings | ConvertTo-Json -Compress | & dotnet user-secrets set --project $project | Out-Null
        if ($LASTEXITCODE -ne 0) { throw 'Could not save user-secrets. Check local profile permissions and run setup again.' }
        $settings.Clear()
        Write-Host 'Configuration saved.'
    }

    Invoke-Dotnet -Arguments @('restore', $project)
    Invoke-Dotnet -Arguments @('build', $project, '--no-restore')
    Write-Host "`nSetup and build completed. Keys and database connectivity have not been validated."
    Write-Host 'Default AI models are already configured in code; no model names or signing key are required.'
    Write-Host 'At startup, MySQL migrations run automatically when a connection string is configured.'
    Write-Host 'If startup fails, check the database server, database name, credentials, and permissions.'
    Write-Host 'To add your first property, create an account, open Host dashboard, create a host profile, and publish an Active rental. Guests book through their own accounts.'

    if ($Start) {
        Write-Host "`nStarting http://localhost:5291. Keep this window open; press Ctrl+C to stop."
        Write-Host 'Refresh the website after the API reports that it is listening.'
        Start-Process -FilePath (Join-Path $PSScriptRoot 'Client/index.html')
        Invoke-Dotnet -Arguments @('run', '--project', $project, '--no-build', '--launch-profile', 'http')
    }
    else {
        Write-Host "`nFrom the repository folder, start the API with:"
        Write-Host 'dotnet run --project API/API.csproj --no-build --launch-profile http'
        Write-Host 'Then open Client/index.html in your browser.'
    }
}
catch {
    Write-Host "`nSetup failed: $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
