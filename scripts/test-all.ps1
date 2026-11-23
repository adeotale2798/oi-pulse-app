$ErrorActionPreference = "Stop"

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$backendRoot = Join-Path $repoRoot "backend"
$frontendRoot = Join-Path $repoRoot "frontend"

function Invoke-TestStep {
    param(
        [string]$Label,
        [string]$WorkingDirectory,
        [string]$Executable,
        [string[]]$Arguments
    )

    Write-Host "`n== $Label =="
    Push-Location $WorkingDirectory
    try {
        & $Executable @Arguments
        if ($LASTEXITCODE -ne 0) {
            throw "$Label failed with exit code $LASTEXITCODE."
        }
    }
    finally {
        Pop-Location
    }
}

Invoke-TestStep `
    -Label "Backend tests and coverage" `
    -WorkingDirectory $backendRoot `
    -Executable "python" `
    -Arguments @(
        "-m", "pytest",
        "--cov=.",
        "--cov-branch",
        "--cov-report=term-missing:skip-covered",
        "--cov-report=html"
    )

Invoke-TestStep `
    -Label "Feedback and expiry helper 100% line/branch coverage" `
    -WorkingDirectory $backendRoot `
    -Executable "python" `
    -Arguments @(
        "-m", "pytest",
        "tests/test_feedback_service.py",
        "tests/test_expiry_kind.py",
        "--cov=feedback_service",
        "--cov=expiry_kind",
        "--cov-branch",
        "--cov-report=term-missing",
        "--cov-fail-under=100"
    )

Invoke-TestStep `
    -Label "Frontend assertion and Jest tests with coverage" `
    -WorkingDirectory $frontendRoot `
    -Executable "yarn" `
    -Arguments @("test:full")

Invoke-TestStep `
    -Label "Frontend lint" `
    -WorkingDirectory $frontendRoot `
    -Executable "yarn" `
    -Arguments @("lint")

Invoke-TestStep `
    -Label "Production frontend build" `
    -WorkingDirectory $frontendRoot `
    -Executable "yarn" `
    -Arguments @("build")

Write-Host "`nAll configured test, coverage, lint, and build steps passed."
