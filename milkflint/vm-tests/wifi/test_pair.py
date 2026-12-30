from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import Mock
from pair import Air, DEFAULT


class Relay(unittest.TestCase):
    def test_levels_use_one_valid_snapshot(self):
        with TemporaryDirectory() as work:
            air = Air(Path(work))
            air.radios = {"main": 2, "ap": 1}
            air.table = Mock()
            air.table.read_text.return_value = '{"main0>ap0":0,"main0>main1":256,"main1>ap0":true}'
            air.refresh()
            air.table.read_text.assert_called_once()
            self.assertEqual(air.levels[(("ap", 0), ("main", 0))], 0)
            self.assertEqual(air.levels[(("main", 0), ("main", 1))], DEFAULT)
            self.assertEqual(air.levels[(("main", 1), ("ap", 0))], DEFAULT)

    def test_truncated_frame(self):
        air = Air(Path("."))
        air.ends["main"] = Mock(stdout=BytesIO(b"\x07\x00\x02"))
        air.carry("main")
        self.assertEqual(air.seen, {})


if __name__ == "__main__":
    unittest.main()
