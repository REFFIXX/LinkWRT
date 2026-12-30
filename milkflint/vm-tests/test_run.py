"""Exercise guest result handling without starting QEMU or connecting to a router."""
import unittest
from io import BytesIO
from unittest.mock import Mock, patch

import run


class GuestResultTest(unittest.TestCase):
    def exercise(self, output, status, *, alone=False, counts=True):
        router = Mock()
        router.failures = []
        router.text.return_value = "/tmp/alone.done"
        with patch.object(run.subprocess, "Popen") as popen, patch.object(run.threading, "Timer") as timer:
            process = popen.return_value
            process.stdout = BytesIO(b"".join(output))
            process.wait.return_value = process.returncode = status
            timer.return_value.finished.is_set.return_value = False
            run.Router.run(router, "setup", counts=counts, alone=alone)
        return router

    def test_partial_output_followed_by_failure(self):
        router = self.exercise([b"ok - one check\n"], 7)
        self.assertEqual(router.failures, ["not ok - setup exited with status 7"])

    def test_detached_result(self):
        router = self.exercise([b"ok - one check\n"], 1, alone=True)
        self.assertTrue(router.failures)
        self.assertIn("echo $?", router.text.call_args_list[0].args[0])
        self.assertIn("cat /tmp/alone.done", router.ssh_command.call_args.args[0])

    def test_keep_existing_results(self):
        self.assertEqual(self.exercise([b"ok - one check\n"], 0).failures, [])
        self.assertEqual(self.exercise([b"ok - saved\n", b"not ok - bad\n"], 1).failures, ["not ok - bad"])
        self.assertTrue(self.exercise([], 0).failures)
        self.assertEqual(self.exercise([b"ok - older release\n"], 1, counts=False).failures, [])


if __name__ == "__main__":
    unittest.main()
