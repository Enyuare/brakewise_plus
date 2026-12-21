#!/usr/bin/env bash
# Flash the Appli image to the external MX25L3233F over SWD (ST-LINK on J1),
# retrying because the flying-wire SWD link drops out. Run from anywhere.
#   ./flash_appli.sh            # 50 kHz, 5 tries
#   FREQ=100 TRIES=3 ./flash_appli.sh
# A failed try that got past erase leaves the board without a working app
# (no USB) until a later try verifies. Logs go to ./flash_logs/.
set -u
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
FREQ="${FREQ:-50}"
TRIES="${TRIES:-5}"
LOGDIR="$(dirname "$0")/flash_logs"
mkdir -p "$LOGDIR"
export PATH=/opt/st/stm32cubeclt_1.23.0/STM32CubeProgrammer/bin:$PATH

for i in $(seq 1 "$TRIES"); do
  log="$LOGDIR/$(date +%Y%m%d_%H%M%S)_try$i.log"
  echo "== try $i (freq=$FREQ kHz) -> $log"
  STM32_Programmer_CLI -c port=SWD freq="$FREQ" mode=UR \
    -el "$REPO/ExtMemLoader/BrakeWise_Plus_MX25L3233F.stldr" \
    -w "$REPO/Appli/build/BrakeWise_Plus_Appli.elf" -v -rst > "$log" 2>&1
  rc=$?
  sed 's/\x1b\[[0-9;]*m//g' "$log" | tr '\r' '\n' | grep -iE 'error|verified|complete' | tail -3
  if [ $rc -eq 0 ]; then echo "OK"; exit 0; fi
done
echo "FAILED after $TRIES tries (re-seat J1 wires: SWDIO, SWCLK, GND, NRST)"
exit 1
