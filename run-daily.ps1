# Daily analytics lane: collect metrics, rebuild reports, log the run.
$ErrorActionPreference = "Continue"

# Node writes UTF-8 to stdout; without this PowerShell decodes it as the console
# OEM codepage and every non-ASCII character lands in the log as mojibake.
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$root = $PSScriptRoot
$logDir = Join-Path $root "logs"
New-Item -ItemType Directory -Force $logDir | Out-Null
$log = Join-Path $logDir ("run-" + (Get-Date -Format "yyyy-MM-dd") + ".log")

"=== Analytics daily run $(Get-Date -Format o) ===" | Out-File $log -Append -Encoding utf8
& node (Join-Path $root "scripts\collect.mjs") 2>&1 | Out-File $log -Append -Encoding utf8
$collectExit = $LASTEXITCODE
& node (Join-Path $root "scripts\report.mjs") 2>&1 | Out-File $log -Append -Encoding utf8
$reportExit = $LASTEXITCODE

# Events lane: in-app event/session stream for michi-maker and tcgscan. It runs
# after the DAU lane and its failures are non-fatal - a missing event stream
# must not cost us the day's DAU history, which cannot be backfilled.
& node (Join-Path $root "scripts\events.mjs") 2>&1 | Out-File $log -Append -Encoding utf8
$eventsExit = $LASTEXITCODE
& node (Join-Path $root "scripts\events-report.mjs") 2>&1 | Out-File $log -Append -Encoding utf8
$eventsReportExit = $LASTEXITCODE

# Print/QR campaign lane: arrivals per printed code, joined to marketing-studio's
# registry of what physically exists on paper. Also non-fatal.
& node (Join-Path $root "scripts\campaigns.mjs") 2>&1 | Out-File $log -Append -Encoding utf8
$campaignsExit = $LASTEXITCODE

# Reddit lane: what a Reddit ad click did after arriving, per day, deploy and creative. Non-fatal.
& node (Join-Path $root "scripts\reddit.mjs") 2>&1 | Out-File $log -Append -Encoding utf8
$redditExit = $LASTEXITCODE

# Plans lane: distinct accounts per entitlement tier. Also non-fatal.
& node (Join-Path $root "scripts\plans.mjs") 2>&1 | Out-File $log -Append -Encoding utf8
$plansExit = $LASTEXITCODE

# Shares lane: who opens a binder that is not theirs. Also non-fatal.
& node (Join-Path $root "scripts\shares.mjs") 2>&1 | Out-File $log -Append -Encoding utf8
$sharesExit = $LASTEXITCODE

# Usage lane: daily binders/slots/scans/cards plus credit consumption. Also non-fatal.
& node (Join-Path $root "scripts\usage.mjs") 2>&1 | Out-File $log -Append -Encoding utf8
$usageExit = $LASTEXITCODE

# Economy lane: points/pickles balances and flows, plus tier-cap utilisation
# across the four apps. Also non-fatal.
& node (Join-Path $root "scripts\economy.mjs") 2>&1 | Out-File $log -Append -Encoding utf8
$economyExit = $LASTEXITCODE

# Geo lane: ingestion coverage maps AND per-script enrichment debt (it owns
# data/enrich.json, one history row per day - a missed day is a hole in the
# burn-down chart). Also non-fatal.
& node (Join-Path $root "scripts\geo.mjs") 2>&1 | Out-File $log -Append -Encoding utf8
$geoExit = $LASTEXITCODE

# New-user geography lane: where real new Doggle/Pickleague users are, against
# the geo lane's ingestion coverage (so it runs AFTER geo.mjs). The digest reads
# its output. Also non-fatal.
& node (Join-Path $root "scripts\newuser-geo.mjs") 2>&1 | Out-File $log -Append -Encoding utf8
$newuserGeoExit = $LASTEXITCODE

# Doggle area requests (DOG-054): DRY RUN. Lists new sign-ups in areas with almost no
# mapped places. Filing for real needs Brian's yes: add --file here AND set liveSince in
# config/coverage-requests.json. Non-fatal.
& node (Join-Path $root "scripts\coverage-requests.mjs") 2>&1 | Out-File $log -Append -Encoding utf8
$coverageRequestsExit = $LASTEXITCODE

# Wishlist lane: who voted for what on michi-maker.com/wishlist. The digest reads it. Non-fatal.
& node (Join-Path $root "scripts\wishlist.mjs") 2>&1 | Out-File $log -Append -Encoding utf8
$wishlistExit = $LASTEXITCODE

# Sources lane (ANA-015): visits sent by AI assistants and search engines, per site. Non-fatal.
& node (Join-Path $root "scripts\sources.mjs") 2>&1 | Out-File $log -Append -Encoding utf8
$sourcesExit = $LASTEXITCODE

"collect exit=$collectExit report exit=$reportExit events exit=$eventsExit eventsReport exit=$eventsReportExit campaigns exit=$campaignsExit reddit exit=$redditExit plans exit=$plansExit shares exit=$sharesExit usage exit=$usageExit economy exit=$economyExit geo exit=$geoExit newuser-geo exit=$newuserGeoExit coverage-requests exit=$coverageRequestsExit wishlist exit=$wishlistExit sources exit=$sourcesExit" | Out-File $log -Append -Encoding utf8

# Daily digest email: new accounts, plan/PRO/trial interactions, yesterday's DAU
# and what those people did. Runs LAST because it reads the other lanes' output
# rather than re-querying - one definition of DAU, not two. Sends only when
# RESEND_API_KEY / DIGEST_FROM / DIGEST_TO are set in .env; otherwise it just
# writes state\digest-latest.html. Also non-fatal.
& node (Join-Path $root "scripts\digest.mjs") --send 2>&1 | Out-File $log -Append -Encoding utf8
$digestExit = $LASTEXITCODE
if ($digestExit -ne 0) { "digest: NOT SENT (exit $digestExit) - see the lines above" | Out-File $log -Append -Encoding utf8 }

# ---------------------------------------------------------------------------
# Auto-commit the day's data.
#
# Only the counts-only files are staged: they are the accumulating history and
# cannot be regenerated once days age out of the window. Everything that embeds
# emails (accounts.json, journeys.json, the HTML reports, logs) is gitignored.
#
# The scan below is a fail-closed backstop, NOT the primary defence - .gitignore
# is. If anything that looks like an email, key or IP reaches the staged diff,
# this unstages and refuses to commit rather than guessing.
# ---------------------------------------------------------------------------
$AutoCommit = $true
$AutoPush   = $true

function Write-Log([string]$msg) { $msg | Out-File $log -Append -Encoding utf8 }

if ($AutoCommit -and (Test-Path (Join-Path $root ".git"))) {
  Push-Location $root
  try {
    git add -- "data/metrics.json" "data/events.json" "data/campaigns.json" "data/campaign-results.json" "data/reddit.json" "data/plans.json" "data/shares.json" "data/usage.json" "data/economy.json" "data/geo.json" "data/enrich.json" "data/newuser-geo.json" "data/wishlist.json" "data/sources.json" "reports/events.md" "reports/campaigns.md" "reports/reddit.md" 2>&1 | Out-Null
    $staged = @(git diff --cached --name-only)

    if ($staged.Count -eq 0) {
      Write-Log "auto-commit: no data changes, nothing to commit"
    }
    else {
      $diff = (git diff --cached | Out-String)
      # Email addresses, Supabase PATs, secret keys, JWTs, and IPv4 literals.
      $pattern = '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}' +
                 '|sbp_[A-Za-z0-9]{8}' +
                 '|sb_secret_[A-Za-z0-9]' +
                 '|eyJhbGciOi' +
                 '|EXCLUDED_IPS=[0-9]' +
                 '|(?<![\d.])((25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(25[0-5]|2[0-4]\d|1?\d?\d)(?![\d.])'
      $hits = @($diff -split "`n" | Select-String -Pattern $pattern)

      if ($hits.Count -gt 0) {
        git reset -q -- "data/metrics.json" "data/events.json" "data/campaigns.json" "data/campaign-results.json" "data/reddit.json" "data/plans.json" "data/shares.json" "data/usage.json" "data/economy.json" "data/geo.json" "data/enrich.json" "data/newuser-geo.json" "data/wishlist.json" "data/sources.json" "reports/events.md" "reports/campaigns.md" "reports/reddit.md" 2>&1 | Out-Null
        Write-Log "auto-commit: ABORTED - staged diff matched $($hits.Count) sensitive pattern(s); nothing committed."
        foreach ($h in $hits | Select-Object -First 5) {
          $line = $h.Line.Trim()
          Write-Log ("  " + $line.Substring(0, [Math]::Min(120, $line.Length)))
        }
        Write-Log "  Inspect with: git diff -- data/metrics.json data/events.json reports/events.md"
      }
      else {
        $stamp = Get-Date -Format "yyyy-MM-dd"
        git commit -q -m "chore(data): daily metrics and events for $stamp" -m "Automated by run-daily.ps1. Counts only; emails and keys stay untracked." 2>&1 | Out-File $log -Append -Encoding utf8
        if ($LASTEXITCODE -eq 0) {
          Write-Log "auto-commit: committed $($staged -join ', ')"
          if ($AutoPush) {
            git push -q origin HEAD 2>&1 | Out-File $log -Append -Encoding utf8
            if ($LASTEXITCODE -eq 0) { Write-Log "auto-commit: pushed to origin" }
            else { Write-Log "auto-commit: push FAILED (exit $LASTEXITCODE) - commit is local only" }
          }
        }
        else {
          Write-Log "auto-commit: commit FAILED (exit $LASTEXITCODE)"
        }
      }
    }
  }
  catch {
    Write-Log "auto-commit: error - $($_.Exception.Message)"
  }
  finally { Pop-Location }
}

# Keep the last 60 logs
Get-ChildItem $logDir -Filter "run-*.log" | Sort-Object Name -Descending | Select-Object -Skip 60 | Remove-Item -Force
exit $collectExit
