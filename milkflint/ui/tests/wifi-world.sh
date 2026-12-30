#!/bin/sh
# Exercise the two country writers without bringing up a radio.
set -eu
cd "$(dirname "$0")/../../.."
wifi=package/network/config/wifi-scripts
append() { echo "$2"; }
emit() {
  country="$1" country_ie=1 hwmode=a doth=1 country3= local_pwr_constraint= spectrum_mgmt_required=0 N=
  eval "$(sed -n '/^[[:space:]]*\[ -n "\$country" \]/,/^[[:space:]]*\[ -n "\$acs_chan_bias"/p' "$wifi/files/lib/netifd/hostapd.sh" | sed '$d')"
  return 0
}
[ -z "$(emit 00)" ]
[ "$(emit AT)" = "$(printf 'country_code=AT\nieee80211d=1\nieee80211h=1')" ]
{
  cat <<'EOF'
let radios = {}, emitted;
global.ubus = { call: () => radios };
function append_vars(config, names) {
  if (names[0] == 'country_code') emitted = config.country_code;
}
EOF
  sed -n '/^function device_country_code(/,/^}/p' "$wifi/files-ucode/usr/share/ucode/wifi/hostapd.uc"
  cat <<'EOF'
radios.a = { config: { country: '00' } };
device_country_code({ country_code: '00' });
assert(!emitted);
device_country_code({ country_code: 'AT' });
assert(emitted == 'AT');
radios.b = { config: { country: 'DE' } };
device_country_code({});
assert(emitted == 'DE');
EOF
} | ucode -
