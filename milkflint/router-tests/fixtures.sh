# Build the sysfs links at test time so a checkout can live on Windows.
# The targets are paths inside the disposable OpenWrt container.
disk_fixtures() {
	mkdir -p "$1/block"
	touch "$1/block/.milkflint-test"
	ln -s /devices/11190000.usb/usb1/1-1/1-1:1.0/host0/target0:0:0/0:0:0:0/block/sda "$1/block/sda"
	if [ "$2" = disk ]; then
		ln -s /devices/11190000.usb/usb1/1-2/1-2:1.0/host1/target1:0:0/1:0:0:0/block/sdb "$1/block/sdb"
	else
		ln -s /devices/ata1/host1/target1:0:0/1:0:0:0/block/sdb "$1/block/sdb"
	fi
}

modem_fixtures() {
	cp -R "$2/sys-modem" "$1/modem"
	mkdir "$1/modem/usb"
	for name in iphone lanport mbim phone stick; do
		ln -s "/fixtures/devices/$name" "$1/modem/usb/$name"
	done
	for spec in iphone:eth4:ipheth lanport:eth3:r8152 mbim:wwan1:cdc_mbim phone:usb0:rndis_host stick:wwan0:qmi_wwan; do
		name=${spec%%:*}
		link=${spec#*:}
		net=${link%:*}
		driver=${link#*:}
		mkdir -p "$1/modem/net/$net" "$1/modem/devices/$name/if0"
		ln -s "../../../drivers/$driver" "$1/modem/devices/$name/if0/driver"
		ln -s "/fixtures/devices/$name/if0" "$1/modem/net/$net/device"
	done
}
