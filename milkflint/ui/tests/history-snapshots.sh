#!/bin/sh
# Exercise the router helpers with in-memory settings. No live services are needed.
set -eu
cd "$(dirname "$0")/../../../package/milkflint/milkflint-ui/files/features"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

{
	cat <<'EOF'
let short=true, renamed=0, removed=0;
function writefile(file,s){return short ? length(s)-1 : length(s);}
function rename(a,b){renamed++;return renamed==2;}
function unlink(file){removed++;}
EOF
	sed -n '/^export function save_snapshot(/,/^};/p' data-statistics/bin/statistics-snapshot.uc | sed 's/^export //'
	cat <<'EOF'
save_snapshot('data','text');
assert(removed==1 && renamed==0);
short=false;
save_snapshot('data','text');
assert(removed==2 && renamed==1);
save_snapshot('data','text');
assert(removed==2 && renamed==2);
EOF
} | ucode -

{
	cat <<'EOF'
const STATE='live', SAVED_STATE='saved';
let disk=0, days=0, original={samples:[{t:9100},{t:6400},{t:10500}],gateway_answers:true,targets:{gateway:'wan'}};
function readfile(file){if(file==STATE)return null;disk++;return sprintf('%J',original);}
function settings(){return {history_days:days};}
function time(){return 10000;}
function restore(){
EOF
	sed -n '/^let samples = /,/^while (true) {/p' network-quality/bin/netquality | sed '$d'
	cat <<'EOF'
	return { samples, gw_answers };
}
assert(length(restore().samples)==0 && disk==0);
days=7;
const after=restore();
assert(length(after.samples)==1 && after.samples[0].t==9100 && after.gw_answers);
original.samples=[{t:12900}];
assert(!restore().gw_answers);
let samples=[{t:4000},{t:9990},{t:11000}], sample={t:10000};
let keep=100, minute=null, minute_rounds=[], route_at=12000, gw_ms=null, gw_answers=true;
const s={history_days:0};
EOF
	sed -n '/A clock correction during sampling/,/const payload =/p' network-quality/bin/netquality | sed '$d'
	echo 'assert(length(samples)==2 && samples[0].t==9990 && samples[1].t==10000 && !gw_answers);'
} | ucode -

# Run the shutdown hooks with a temporary filesystem.
uci() {
	case "$3" in
		milkflint.datastats.history) echo "$history" ;;
		milkflint.datastats.enabled) echo "$counting" ;;
		milkflint.netquality.history_days) echo "$days" ;;
		*) exit 1 ;;
	esac
}
mkdir "$tmp/ram" "$tmp/disk"
for service in data-statistics network-quality; do
	sed "s|/tmp/milkflint|$tmp/ram|g; s|/etc/milkflint|$tmp/disk|g" "$service/init" > "$tmp/init.sh"
	unset STOP
	. "$tmp/init.sh"
	# rc.common needs a stop order to run the save hook at shutdown.
	[ -n "${STOP:-}" ]
	if [ "$service" = data-statistics ]; then
		history=1 counting=1
		echo sample > "$HISTORY_STATE"
		stop_service
		cmp "$HISTORY_STATE" "$SAVED_HISTORY"
		counting=0
		stop_service
		[ ! -e "$HISTORY_STATE" ] && [ ! -e "$SAVED_HISTORY" ] || exit 1
	else
		days=7
		echo sample > "$tmp/ram/netquality.json"
		stop_service
		cmp "$tmp/ram/netquality.json" "$SAVED"
		days=0
		stop_service
		[ ! -e "$SAVED" ]
	fi
done
echo "History and log backup settings passed"
