# A router with three radios, one for each band (run.py, part "radios"). A fourth one is the phone
# next to it, in a network of its own: /root/phone on, /root/phone off.
apk update >/dev/null 2>&1
apk add kmod-mac80211-hwsim wpad-basic-mbedtls iwinfo iw ip-full mwan3 >/tmp/apk.log 2>&1 || { tail -n 5 /tmp/apk.log; exit 1; }
rmmod mac80211_hwsim 2>/dev/null
echo 'mac80211_hwsim radios=4' > /etc/modules.d/mac80211-hwsim
insmod mac80211_hwsim radios=4
sleep 3
cat > /root/phone.conf <<X
interface=wlan9
driver=nl80211
ssid=Phone
hw_mode=g
channel=11
beacon_int=20
ieee80211n=1
wpa=2
wpa_key_mgmt=WPA-PSK
rsn_pairwise=CCMP
wpa_passphrase=phone-password
X
cat > /root/phone <<'X'
#!/bin/sh
in="ip netns exec phone"
[ "$1" = off ] && { kill $(cat /tmp/phone.pid); exit; }
ip netns list | grep -q phone || {
	ip netns add phone
	iw phy "$(ls /sys/class/ieee80211 | tail -n 1)" set netns name phone
	$in iw phy "$($in iw phy | sed -n 's/^Wiphy //p')" interface add wlan9 type __ap
	$in ip link set lo up
	$in ip addr add 1.1.1.1/32 dev lo
	$in ip addr add 9.9.9.9/32 dev lo
	# it is not a radio of this router, whatever OpenWrt found at the start
	uci -q delete wireless.radio3
	uci -q delete wireless.default_radio3
	uci commit wireless
	ubus call network reload
	sleep 3
}
$in hostapd -B -P /tmp/phone.pid /root/phone.conf >/dev/null
$in ip addr replace 10.77.0.1/24 dev wlan9
[ -f /tmp/phone-dns.pid ] && kill "$(cat /tmp/phone-dns.pid)" 2>/dev/null
$in dnsmasq -C /dev/null -i wlan9 --bind-interfaces -p 0 -F 10.77.0.50,10.77.0.99,1h -x /tmp/phone-dns.pid --dhcp-leasefile=/tmp/phone.leases
X
chmod +x /root/phone
/root/phone on
wifi config
n=0
for band in 2g:1:HE20 5g:36:HE80 6g:37:HE80; do
	rest=${band#*:}
	uci -q delete wireless.radio$n.disabled
	uci -q delete wireless.default_radio$n.disabled
	uci set wireless.radio$n.band=${band%%:*}
	uci set wireless.radio$n.channel=${rest%%:*}
	uci set wireless.radio$n.htmode=${rest#*:}
	uci set wireless.radio$n.country=DK
	n=$((n + 1))
done
uci set wireless.default_radio2.encryption=sae
uci set wireless.default_radio2.key=milk-and-cookies
uci commit wireless
wifi reload
echo ready
