<#
.SYNOPSIS
  Lightweight background wake listener for OpenCode HandsFree (Windows).

.DESCRIPTION
  Uses the built-in Windows speech recognizer (System.Speech) with a tiny
  grammar containing only the wake phrase, so it stays a few MB and needs no
  model download. When the phrase is heard with enough confidence it launches
  OpenCode Desktop (or brings it forward by launching it again).

  Honest limits: this opens the app; it cannot press the conversation button
  inside OpenCode Desktop, because the plugin host exposes no external API.
  Enable "Conversation mode in new chats" in Settings > Voice > Experimental
  so a fresh chat is ready to talk. Recognition quality depends on the
  Windows speech language installed; add phrases in your language to the
  config if needed.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\wake-listener.ps1
  powershell -ExecutionPolicy Bypass -File .\wake-listener.ps1 -Install
  powershell -ExecutionPolicy Bypass -File .\wake-listener.ps1 -Uninstall
#>
param(
    [switch]$Install,
    [switch]$Uninstall,
    [string]$ConfigPath = (Join-Path $PSScriptRoot "wake-listener.config.json")
)

$ErrorActionPreference = "Stop"
$startupShortcut = Join-Path ([Environment]::GetFolderPath("Startup")) "OpenCode Wake Listener.lnk"

if ($Uninstall) {
    Remove-Item $startupShortcut -Force -ErrorAction SilentlyContinue
    Write-Host "Removed auto-start shortcut."
    return
}
if ($Install) {
    $shell = New-Object -ComObject WScript.Shell
    $shortcut = $shell.CreateShortcut($startupShortcut)
    $shortcut.TargetPath = "powershell.exe"
    $shortcut.Arguments = "-WindowStyle Hidden -ExecutionPolicy Bypass -File `"$PSCommandPath`""
    $shortcut.WorkingDirectory = $PSScriptRoot
    $shortcut.Save()
    Write-Host "Auto-start installed: $startupShortcut"
    Write-Host "Start it now with: powershell -ExecutionPolicy Bypass -File `"$PSCommandPath`""
    return
}

$config = Get-Content $ConfigPath -Raw | ConvertFrom-Json
$phrases = @($config.phrase) + @($config.alsoPhrases) | Where-Object { $_ }
$confidence = if ($config.confidence) { [double]$config.confidence } else { 0.6 }
$cooldown = if ($config.cooldownSeconds) { [int]$config.cooldownSeconds } else { 10 }

function Find-OpenCodeDesktop {
    if ($config.openCodeDesktopPath -and (Test-Path $config.openCodeDesktopPath)) {
        return $config.openCodeDesktopPath
    }
    $candidates = @(
        (Join-Path $env:LOCALAPPDATA "Programs\OpenCode\OpenCode.exe"),
        (Join-Path $env:LOCALAPPDATA "OpenCode\OpenCode.exe"),
        (Join-Path $env:ProgramFiles "OpenCode\OpenCode.exe")
    )
    foreach ($candidate in $candidates) {
        if (Test-Path $candidate) { return $candidate }
    }
    $command = Get-Command "opencode-desktop" -ErrorAction SilentlyContinue
    if ($command) { return $command.Source }
    return $null
}

Add-Type -AssemblyName System.Speech
$recognizer = New-Object System.Speech.Recognition.SpeechRecognitionEngine
$choices = New-Object System.Speech.Recognition.Choices
foreach ($phrase in $phrases) { $choices.Add($phrase) }
$grammar = New-Object System.Speech.Recognition.Grammar(
    (New-Object System.Speech.Recognition.GrammarBuilder($choices)))
$recognizer.LoadGrammar($grammar)
$recognizer.SetInputToDefaultAudioDevice()

Write-Host "Listening for: $($phrases -join ', ')  (Ctrl+C to stop)"
$lastLaunch = [DateTime]::MinValue
while ($true) {
    $result = $recognizer.Recognize()
    if (-not $result) { continue }
    if ($result.Confidence -lt $confidence) { continue }
    if (((Get-Date) - $lastLaunch).TotalSeconds -lt $cooldown) { continue }
    $lastLaunch = Get-Date
    Write-Host "Heard '$($result.Text)' ($([Math]::Round($result.Confidence, 2))) - launching OpenCode ($($config.target))"
    if ($config.target -eq "web") {
        $url = if ($config.webURL) { $config.webURL } else { "http://127.0.0.1:28894" }
        Start-Process $url
    } elseif ($config.target -eq "cli") {
        $cli = if ($config.cliCommand) { $config.cliCommand } else { "opencode" }
        Start-Process powershell -ArgumentList "-NoExit", "-Command", $cli
    } else {
        $exe = Find-OpenCodeDesktop
        if ($exe) {
            Start-Process $exe
        } else {
            Write-Warning "OpenCode Desktop not found. Set openCodeDesktopPath in $ConfigPath"
        }
    }
}
