# FileBound functional pilot — run 52130397727

- commit: 95b99c8cc1b58ebfa55ce7365e38c7acc0b6599f
- emulator: Android API 33 x86_64 (pixel_4, KVM)
- fixture: filebound-noise-1mb.pdf (tests/fixtures/noise-1mb.pdf, sha256 c4072f05b5f95ab4d6d18fcec9d9436495d27422ce2b7178d2fca1ad8769eba1)
- output validation: {"file":"tests/fixtures/noise-1mb.pdf","pages":2,"encrypted":false,"bytes":1048988}
{"file":"pilot-out/filebound-noise-1mb.pdf","pages":2,"encrypted":false,"bytes":1048988}

run_id: 52130397727
run_url: https://github.com/saturogojo777/FileBound/actions/runs/52130397727
commit: 95b99c8cc1b58ebfa55ce7365e38c7acc0b6599f
ref: arena/8b3dda08-filebound
emulator_api: 33
started_utc: 2026-12-27T15:29:51Z
apk_path: app/build/outputs/apk/debug/app-debug.apk
apk_size_bytes: 30326258
apk_sha256: 75879cde396c8fd5c5877428f3c24c24cb3f67c32f66eea9bfddfac8e7284838
build | PASS | debug APK assembled
emulator-boot | PASS | API 33 x86_64 booted in 28s
launch | PASS | app installed in 19s; home UI shows tool cards (Compress PDF visible)
fixture-push | PASS | filebound-noise-1mb.pdf sha256 on device=c4072f05b5f95ab4d6d18fcec9d9436495d27422ce2b7178d2fca1ad8769eba1 (repo=c4072f05b5f95ab4d6d18fcec9d9436495d27422ce2b7178d2fca1ad8769eba1)
navigate-compress | PASS | Compress tool open, intake reached (UI dump)
picker-import | PASS | filebound-noise-1mb.pdf picked via system picker and loaded in app
cdp | INFO | DevTools socket found; page target acquired via CDP
compress-start | PASS | tapped Compress at 2026-12-27T15:34:14Z
compress | PASS | elapsed=18s (preset, Ghostscript worker in WebView)
save-open | PASS | app reported saved as 'filebound-noise-1mb.pdf'
output-retrieve | PASS | pulled filebound-noise-1mb.pdf (1048988 bytes, sha256=c4072f05b5f95ab4d6d18fcec9d9436495d27422ce2b7178d2fca1ad8769eba1, identical_to_fixture=yes); validation: {"file":"tests/fixtures/noise-1mb.pdf","pages":2,"encrypted":false,"bytes":1048988}
{"file":"pilot-out/filebound-noise-1mb.pdf","pages":2,"encrypted":false,"bytes":1048988}
original-unchanged | PASS | fixture sha256 identical after flow (c4072f05b5f95ab4d6d18fcec9d9436495d27422ce2b7178d2fca1ad8769eba1)
logcat | PASS | logcat-tail.txt + filebound-log.txt captured; FATAL-filebound=0 crash-excerpt-lines=14
