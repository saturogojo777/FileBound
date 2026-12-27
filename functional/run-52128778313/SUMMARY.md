# FileBound functional pilot — run 52128778313

- commit: 84af76e890d3999e8590796d00eb7ae263d1f184
- emulator: Android API 33 x86_64 (pixel_4, KVM)
- fixture: filebound-noise-1mb.pdf (tests/fixtures/noise-1mb.pdf, sha256 c4072f05b5f95ab4d6d18fcec9d9436495d27422ce2b7178d2fca1ad8769eba1)
- output validation: none

run_id: 52128778313
run_url: https://github.com/saturogojo777/FileBound/actions/runs/52128778313
commit: 84af76e890d3999e8590796d00eb7ae263d1f184
ref: arena/8b3dda08-filebound
emulator_api: 33
started_utc: 2026-12-27T15:16:51Z
apk_path: app/build/outputs/apk/debug/app-debug.apk
apk_size_bytes: 30326258
apk_sha256: ef708153cfcfee15923c9a3436f01c885e9c11040d88f91bf932e120a00a339d
build | PASS | debug APK assembled
emulator-boot | PASS | API 33 x86_64 booted in 34s
launch | PASS | app installed in 17s; home UI shows tool cards (Compress PDF visible)
fixture-push | PASS | filebound-noise-1mb.pdf sha256 on device=c4072f05b5f95ab4d6d18fcec9d9436495d27422ce2b7178d2fca1ad8769eba1 (repo=c4072f05b5f95ab4d6d18fcec9d9436495d27422ce2b7178d2fca1ad8769eba1)
navigate-compress | PASS | Compress tool open, intake reached (UI dump)
picker-import | PASS | filebound-noise-1mb.pdf picked via system picker and loaded in app
compress | BLOCKED | Compress button not found after import (see ui-after-pick.xml)
save-open | NOT TESTED | skipped: compression did not complete
output-retrieve | NOT TESTED | skipped: no saved output name
original-unchanged | PASS | fixture sha256 identical after flow (c4072f05b5f95ab4d6d18fcec9d9436495d27422ce2b7178d2fca1ad8769eba1)
logcat | PASS | logcat-tail.txt + filebound-log.txt captured; FATAL-filebound=0 crash-excerpt-lines=9
