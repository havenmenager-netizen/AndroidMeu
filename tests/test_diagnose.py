import json
import subprocess
import sys
import unittest
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT_DIR / "scripts"))

import diagnose  # noqa: E402


class DiagnoseTests(unittest.TestCase):
    def test_collect_full_diagnostic_structure(self) -> None:
        report = diagnose.collect_full_diagnostic(str(ROOT_DIR))
        required_keys = {
            "timestamp",
            "os",
            "cpu",
            "memory",
            "disk",
            "kvm",
            "androidKernel",
            "gpu",
            "privileges",
            "compatibility",
        }
        self.assertTrue(required_keys.issubset(report.keys()))
        self.assertGreaterEqual(report["cpu"]["cores"], 1)
        self.assertGreater(report["memory"]["totalMb"], 0)
        self.assertIn(report["compatibility"]["redroid"]["status"], ("compatible", "needs_setup", "incompatible"))
        self.assertIn(report["compatibility"]["softwareFallback"]["status"], ("available_slow", "incompatible"))

    def test_cli_json_output(self) -> None:
        proc = subprocess.run(
            [sys.executable, str(ROOT_DIR / "scripts" / "diagnose.py"), "--json", "--workspace", str(ROOT_DIR)],
            capture_output=True,
            text=True,
            check=True,
        )
        parsed = json.loads(proc.stdout)
        self.assertIn("os", parsed)
        self.assertIn("compatibility", parsed)

    def test_evaluate_compatibility_gvisor_is_incompatible(self) -> None:
        os_info = {
            "distro": "Debian",
            "kernelRelease": "4.19.0-gvisor",
            "kernelMajor": 4,
            "kernelMinor": 19,
            "isGvisor": True,
        }
        cpu = {"architecture": "x86_64", "cores": 4, "virtualizationFlags": {"hardwareVirtSupported": False}, "supportedRedroidArch": True}
        mem = {"totalMb": 8192, "totalGb": 8.0}
        disk = {"freeGb": 50.0}
        kvm = {"usable": False, "reason": "Ausente"}
        android = {"binderReady": False, "psiSupported": False, "availableModules": {"binder_linux": False}}
        priv = {"isRoot": False, "passwordlessSudo": False, "dockerInstalled": False, "dockerDaemonRunning": False, "dockerError": "no", "qemuInstalled": False}
        gpu = {"hasHardwareDri": False}

        comp = diagnose.evaluate_compatibility(os_info, cpu, mem, disk, kvm, android, priv, gpu)
        self.assertEqual(comp["redroid"]["status"], "incompatible")
        self.assertFalse(comp["redroid"]["canAutoInstall"])
        self.assertEqual(comp["softwareFallback"]["status"], "incompatible")


if __name__ == "__main__":
    unittest.main()
