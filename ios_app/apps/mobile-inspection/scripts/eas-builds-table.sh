#!/usr/bin/env bash
# Prints a Markdown table of download links for finished EAS builds.
# Usage: bun run builds:table   (or: scripts/eas-builds-table.sh [limit] > BUILDS.md)
# Requires eas-cli (logged in, or EXPO_TOKEN set) and jq.
set -euo pipefail

limit="${1:-25}"

cd "$(dirname "$0")/.."

builds="$(eas build:list --status finished --json --non-interactive --limit "$limit")"

echo "# EAS Builds"
echo
echo "_Generated $(date -u +"%Y-%m-%d %H:%M UTC")_"
echo
echo "| Date | Platform | Version | Build | Profile | Download |"
echo "|------|----------|---------|-------|---------|----------|"

jq -r '
  .[]
  | select(.artifacts.buildUrl != null)
  | (.artifacts.buildUrl | split(".") | last) as $ext
  | "| \(.completedAt[0:10]) | \(.platform) | \(.appVersion) | \(.appBuildVersion) | \(.buildProfile) | [\($ext)](\(.artifacts.buildUrl)) |"
' <<< "$builds"
