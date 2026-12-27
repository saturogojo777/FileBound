# FileBound functional pilot — run 52126198808

- commit: 25c52fb1d2e1fa50ba57f01a3f22296bb0478490
- emulator: Android API 33 x86_64 (pixel_4, KVM)
- fixture: filebound-noise-1mb.pdf (tests/fixtures/noise-1mb.pdf, sha256 c4072f05b5f95ab4d6d18fcec9d9436495d27422ce2b7178d2fca1ad8769eba1)
- output validation: none

run_id: 52126198808
run_url: https://github.com/saturogojo777/FileBound/actions/runs/52126198808
commit: 25c52fb1d2e1fa50ba57f01a3f22296bb0478490
ref: arena/8b3dda08-filebound
emulator_api: 33
started_utc: 2026-12-27T14:56:12Z
apk_path: app/build/outputs/apk/debug/app-debug.apk
apk_size_bytes: 30326260
apk_sha256: 569b85becd42d0f2b1637311978a242383e4ac6bcff23e3b893e2f828ef48184
build | PASS | debug APK assembled
emulator-boot | PASS | API 33 x86_64 booted in 38s
launch | BLOCKED | app launched but home tool cards not found in UI dump (see shot-01-home.png / ui-home.xml; possible old-WebView blank)
fixture-push | FAIL | filebound-noise-1mb.pdf sha256 on device= (repo=c4072f05b5f95ab4d6d18fcec9d9436495d27422ce2b7178d2fca1ad8769eba1)
navigate-compress | BLOCKED | Compress intake not reached (see shot-02-compress-tool.png)
picker-import | BLOCKED | fixture not confirmed loaded in app (see shot-03 + ui-picker-s*.xml)
compress | NOT TESTED | skipped: picker import not confirmed
save-open | NOT TESTED | skipped: compression did not complete
output-retrieve | NOT TESTED | skipped: no saved output name
original-unchanged | FAIL | fixture sha256 changed: before=c4072f05b5f95ab4d6d18fcec9d9436495d27422ce2b7178d2fca1ad8769eba1 after=
logcat | PASS | logcat-tail.txt + filebound-log.txt captured; FATAL=0 crash-excerpt-lines=0
