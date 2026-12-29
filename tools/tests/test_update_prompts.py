import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import device_scripts


class UpdatePromptTests(unittest.TestCase):
    app_ids = (
        "org.tizen.tv.swu",
        "org.tizen.tv.swu-update-details",
        "org.tizen.tv.swu-standalone",
        "org.tizen.tv.swu-voice-notification",
    )

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        (self.root / "os-release").write_text("BUILD_ID=test\n")
        (self.root / "boot").write_text("test-boot\n")
        (self.root / "settings.tsv").write_text(
            "".join(
                f"{app}\tcom.samsung.tv.swu-ui\t1\t0\t0\t1\t0\t0\n"
                for app in self.app_ids
            )
        )

    def run_control(self, mode, *, fail_write_app="", malformed_app="", build="test"):
        script = device_scripts.UPDATE_PROMPTS.replace("@@MODE@@", mode).replace(
            "@@BUILD@@", build
        )
        for original, target in (
            (
                "/opt/usr/home/owner/share/frame-update-prompts-v1",
                self.root / "journal",
            ),
            ("/run/frame-runtime-v1.lock", self.root / "lock"),
            ("/etc/os-release", self.root / "os-release"),
            ("/proc/sys/kernel/random/boot_id", self.root / "boot"),
            (
                "export PATH=/usr/sbin:/usr/bin:/sbin:/bin",
                "export PATH=/usr/bin:/bin",
            ),
        ):
            script = script.replace(original, str(target))
        helpers = r"""
id() { echo 0; }
stat() {
 if [[ $1 == -c && $2 == '%u:%a' ]]; then echo '0:700'; return 0; fi
 command /usr/bin/stat "$@"
}
gdbus() {
 local method='' app='' line found=0 out='' tmp
 shift
 while (( $# )); do
  case "$1" in
   --method) method=$2; shift 2;;
   --dest|--object-path) shift 2;;
   --system) shift;;
   *) break;;
  esac
 done
 if [[ $method == *.get_setting_by_app_id ]]; then
  app=$1
  if [[ $app == "$MALFORMED_APP" ]]; then echo 'garbage'; return 0; fi
  line=$(awk -F '\t' -v a="$app" '$1 == a {print $2 "\t" $3 "\t" $4 "\t" $5 "\t" $6 "\t" $7 "\t" $8}' "$TEST_ROOT/settings.tsv")
  [[ -n $line ]] || return 1
  IFS=$'\t' read -r pkg allow dnd vis popup lock disabled <<< "$line"
  printf "(<('%s', '%s', %s, %s, %s, %s, %s, %s)>,)\n" "$pkg" "$app" "$allow" "$dnd" "$vis" "$popup" "$lock" "$disabled"
  return 0
 fi
 if [[ $method == *.update_noti_setting ]]; then
  pkg=$1; app=$2; allow=$3; dnd=$4; vis=$5; popup=$6; lock=$7; uid=$8
  [[ $pkg == com.samsung.tv.swu-ui && $uid == 5001 ]] || return 1
  if [[ $app == "$FAIL_WRITE_APP" ]]; then return 1; fi
  tmp="$TEST_ROOT/settings.tmp"
  : > "$tmp"
  while IFS=$'\t' read -r a p al dd vv pp ll dis; do
   if [[ $a == "$app" ]]; then
    printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "$a" "$p" "$allow" "$dnd" "$vis" "$popup" "$lock" "$dis" >> "$tmp"
   else
    printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "$a" "$p" "$al" "$dd" "$vv" "$pp" "$ll" "$dis" >> "$tmp"
   fi
  done < "$TEST_ROOT/settings.tsv"
  mv "$tmp" "$TEST_ROOT/settings.tsv"
  return 0
 fi
 return 1
}
"""
        return subprocess.run(
            ["/bin/bash"],
            input=helpers + script,
            text=True,
            capture_output=True,
            env=os.environ
            | {
                "TEST_ROOT": str(self.root),
                "FAIL_WRITE_APP": fail_write_app,
                "MALFORMED_APP": malformed_app,
            },
        )

    def rows(self):
        return {
            line.split("\t")[0]: line.split("\t")[2:]
            for line in (self.root / "settings.tsv").read_text().splitlines()
        }

    def test_apply_status_restore_preserves_originals(self):
        original = self.rows()
        for operation in ("apply", "status", "apply", "restore", "restore", "status"):
            result = self.run_control(operation)
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        rows = self.rows()
        self.assertEqual(rows, original)
        self.assertTrue((self.root / "journal/complete").exists())
        self.assertTrue((self.root / "journal/restored").exists())
        self.assertNotEqual(self.run_control("apply").returncode, 0)

    def test_partial_write_failure_rolls_back_and_retains_journal(self):
        original = self.rows()
        result = self.run_control(
            "apply", fail_write_app="org.tizen.tv.swu-update-details"
        )
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(self.rows(), original)
        self.assertTrue((self.root / "journal/restored").exists())
        self.assertFalse((self.root / "journal/complete").exists())
        self.assertNotEqual(self.run_control("apply").returncode, 0)
        self.assertEqual((self.root / "journal/apps.tsv").read_text().count("\n"), 4)

    def test_incomplete_resume_only_accepts_original_or_suppressed_rows(self):
        journal = self.root / "journal"
        journal.mkdir(mode=0o700)
        (journal / "apps.tsv").write_text(
            "".join(
                f"{app}\tcom.samsung.tv.swu-ui\t1\t0\t0\t1\t0\t0\n"
                for app in self.app_ids
            )
        )
        (journal / "boot-id").write_text("old-boot\n")
        lines = (self.root / "settings.tsv").read_text().splitlines()
        lines[0] = "org.tizen.tv.swu\tcom.samsung.tv.swu-ui\t0\t0\t0\t0\t0\t0"
        (self.root / "settings.tsv").write_text("\n".join(lines) + "\n")
        result = self.run_control("apply")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("Resuming incomplete", result.stdout)
        self.assertTrue((journal / "complete").exists())

    def test_drift_is_rejected_without_mutation(self):
        journal = self.root / "journal"
        journal.mkdir(mode=0o700)
        (journal / "apps.tsv").write_text(
            "".join(
                f"{app}\tcom.samsung.tv.swu-ui\t1\t0\t0\t1\t0\t0\n"
                for app in self.app_ids
            )
        )
        (journal / "boot-id").write_text("old-boot\n")
        lines = (self.root / "settings.tsv").read_text().splitlines()
        lines[1] = (
            "org.tizen.tv.swu-update-details\tcom.samsung.tv.swu-ui\t1\t1\t0\t1\t0\t0"
        )
        (self.root / "settings.tsv").write_text("\n".join(lines) + "\n")
        before = (self.root / "settings.tsv").read_text()
        result = self.run_control("apply")
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual((self.root / "settings.tsv").read_text(), before)
        self.assertFalse((journal / "complete").exists())

    def test_restore_drift_is_rejected(self):
        self.assertEqual(self.run_control("apply").returncode, 0)
        lines = (self.root / "settings.tsv").read_text().splitlines()
        lines[0] = "org.tizen.tv.swu\tcom.samsung.tv.swu-ui\t0\t1\t0\t0\t0\t0"
        (self.root / "settings.tsv").write_text("\n".join(lines) + "\n")
        before = (self.root / "settings.tsv").read_text()
        result = self.run_control("restore")
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual((self.root / "settings.tsv").read_text(), before)

    def test_malformed_or_missing_readback_fails_closed(self):
        result = self.run_control("apply", malformed_app="org.tizen.tv.swu")
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse((self.root / "journal").exists())
        result = self.run_control("status", build="other")
        self.assertNotEqual(result.returncode, 0)
        lines = (self.root / "settings.tsv").read_text().splitlines()
        (self.root / "settings.tsv").write_text("\n".join(lines[1:]) + "\n")
        result = self.run_control("status")
        self.assertNotEqual(result.returncode, 0)
