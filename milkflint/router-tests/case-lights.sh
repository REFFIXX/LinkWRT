#!/bin/sh
# ash case-lights.sh path/to/base-files/files: the LED service and the boot lights during quiet hours
sys=$(mktemp -d)
trap 'rm -rf "$sys"' EXIT
bad=0
check() {
	if [ "$2" = "$3" ]; then echo "ok - $1"; else echo "not ok - $1: $2, not $3"; bad=1; fi
}
mkdir -p "$sys/dt/aliases" "$sys/dt/leds/white" "$sys/leds"
for job in boot running upgrade; do printf /leds/white > "$sys/dt/aliases/led-$job"; done
printf white:system > "$sys/dt/leds/white/label"
for file in leds.sh diag.sh led; do
	sed "s|/sys/class/leds|$sys/leds|g; s|/proc/device-tree|$sys/dt|g; s|/lib/functions/leds.sh|$sys/leds.sh|g; s|/etc/diag.sh|$sys/diag.sh|g
		s|/tmp/sysinfo/board_name|$sys/board|g; s|/usr/libexec/milkflint/case-leds|$sys/case-leds|g; s|/tmp/milkflint-case-led|$sys/case-led|g
		s|/usr/share/milkflint/addon|$sys/addon|g; s|/var/run/led.state|$sys/led.state|g" "$(find "$1" -path "*/$file" -type f)" > "$sys/$file"
done
printf '#!/bin/sh\n[ "$1" = quiet ] && [ -e "%s/night" ]\n' "$sys" > "$sys/case-leds"
chmod +x "$sys/case-leds"
extra_command() { :; }
config_load() { :; }
config_foreach() { :; }
off=
uci() { echo "$off"; }
. "$sys/led"
. "$sys/diag.sh"
# white, blue and the light of another part, each "trigger brightness"
set_lights() {
	for led in white:system blue:run other; do
		mkdir -p "$sys/leds/$led"
		echo none > "$sys/leds/$led/trigger"
		echo "$1" > "$sys/leds/$led/brightness"
	done
}
lights() {
	for led in white:system blue:run other; do printf '%s %s, ' "$(cat "$sys/leds/$led/trigger")" "$(cat "$sys/leds/$led/brightness")"; done
}
# run LIGHTS COMMAND...: what the lights are after it
run() { set_lights "$1"; shift; ( "$@" ); lights; }

echo glinet,gl-mt3000 > "$sys/board"
check 'by day the end of the start turns the white light on' "$(run 0 set_state done)" 'none 255, none 0, none 0, '
check 'by day turnon gives the normal light' "$(run 1 turnon)" 'none 255, none 0, none 0, '
check 'by day blink blinks with all' "$(run 1 blink)" 'timer 0, timer 0, timer 0, '
off=1
check 'lights off stay off at the end of the start' "$(run 0 set_state done)" 'none 0, none 0, none 0, '
check 'lights off stay off with turnon' "$(run 1 turnon)" 'none 0, none 0, none 0, '
off=
touch "$sys/night"
check 'at night the case is dark at the end of the start' "$(run 1 set_state done)" 'none 0, none 1, none 1, '
check 'at night turnon leaves the case alone' "$(run 7 turnon)" 'none 7, none 7, none 0, '
check 'at night blink leaves the case alone' "$(run 7 blink)" 'none 7, none 7, timer 0, '
check 'an upgrade blinks at night too' "$(run 0 set_state upgrade | cut -d, -f1)" 'timer 0'

( flock 8; sleep 3; touch "$sys/released" ) 8>"$sys/case-led.lock" &
sleep 1
check 'a writer waits for the one before it' "$(run 0 set_state done >/dev/null; [ -e "$sys/released" ] && echo waited)" waited

echo another,router > "$sys/board"
check 'another router has no quiet hours' "$(run 0 set_state done)" 'none 255, none 0, none 0, '
echo 'set_state() { echo "$1" > "'"$sys"'/own"; }' > "$sys/diag.sh"
run 1 turnon > /dev/null 2>&1
check 'a platform with a diag.sh of its own is asked in its own way' "$(cat "$sys/own")" 'done'
exit $bad
