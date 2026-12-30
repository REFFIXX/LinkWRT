"""Check service selection and failure paths without a guest."""
import unittest
from unittest.mock import Mock
import run


class Upgrade(unittest.TestCase):
    def router(self):
        router = Mock()
        router.text.side_effect = [
            "milkflint.tailscale\nmilkflint.firewalllog\nmilkflint.luci\nmilkflint.tuning",
            '"limits"', "true", "",
        ]
        router.ssh.return_value.returncode = 0
        return router

    def test_only_new_features_are_enabled_after_the_upgrade(self):
        router = self.router()
        run.upgrade(router, Mock(), False)
        writes = [c.args for c in router.ssh.call_args_list if c.args[0].startswith("cat > /tmp/vm/")]
        self.assertEqual(writes, [("cat > /tmp/vm/skip", b"usb-share\n"), ("cat > /tmp/vm/only", b"usb-share\n")])
        self.assertEqual([c.args[0] for c in router.run.call_args_list], ["setup", "on", "check old", "on", "check"])

    def test_upload_error_is_reported_at_the_transfer(self):
        router = self.router()
        router.ssh.side_effect = [Mock(returncode=0), Mock(returncode=1)]
        with self.assertRaisesRegex(run.Broken, "upload"):
            run.upgrade(router, Mock(), False)
        router.wait.assert_not_called()


if __name__ == "__main__":
    unittest.main()
