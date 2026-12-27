# FileBound functional pilot — run 52129584431

- commit: 44c70c86514e3177901fbc3b4ad0c7928e002aaf
- emulator: Android API 33 x86_64 (pixel_4, KVM)
- fixture: filebound-noise-1mb.pdf (tests/fixtures/noise-1mb.pdf, sha256 c4072f05b5f95ab4d6d18fcec9d9436495d27422ce2b7178d2fca1ad8769eba1)
- output validation: none

run_id: 52129584431
run_url: https://github.com/saturogojo777/FileBound/actions/runs/52129584431
commit: 44c70c86514e3177901fbc3b4ad0c7928e002aaf
ref: arena/8b3dda08-filebound
emulator_api: 33
started_utc: 2026-12-27T15:23:12Z
apk_path: app/build/outputs/apk/debug/app-debug.apk
apk_size_bytes: 30326262
apk_sha256: 4f49f0c93b60bbd02b55b88b9f663a2e11651e3c77784353f4b94fa2e395aead
build | PASS | debug APK assembled
emulator-boot | PASS | API 33 x86_64 booted in 43s
launch | PASS | app installed in 21s; home UI shows tool cards (Compress PDF visible)
fixture-push | PASS | filebound-noise-1mb.pdf sha256 on device=c4072f05b5f95ab4d6d18fcec9d9436495d27422ce2b7178d2fca1ad8769eba1 (repo=c4072f05b5f95ab4d6d18fcec9d9436495d27422ce2b7178d2fca1ad8769eba1)
navigate-compress | PASS | Compress tool open, intake reached (UI dump)
picker-import | PASS | filebound-noise-1mb.pdf picked via system picker and loaded in app
cdp | INFO | DevTools socket found; page target acquired via CDP
compress-start | PASS | tapped Compress at 2026-12-27T15:28:06Z
compress | PASS | elapsed=21s (preset, Ghostscript worker in WebView)
save-open | PASS | app reported saved as 'filebound-noise-1mb.pdf

Done
Home
All Tools
Files
Settings'
output-retrieve | BLOCKED | 'filebound-noise-1mb.pdf

Done
Home
All Tools
Files
Settings' found in neither Documents/FileBound nor app External (see device-output-dirs.txt)
original-unchanged | PASS | fixture sha256 identical after flow (c4072f05b5f95ab4d6d18fcec9d9436495d27422ce2b7178d2fca1ad8769eba1)
logcat | PASS | logcat-tail.txt + filebound-log.txt captured; FATAL-filebound=0 crash-excerpt-lines=14
