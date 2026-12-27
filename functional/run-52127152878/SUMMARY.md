# FileBound functional pilot — run 52127152878

- commit: 3ab3673fa09a9e3418f88b2e9461547ebaa1f350
- emulator: Android API 33 x86_64 (pixel_4, KVM)
- fixture: filebound-noise-1mb.pdf (tests/fixtures/noise-1mb.pdf, sha256 c4072f05b5f95ab4d6d18fcec9d9436495d27422ce2b7178d2fca1ad8769eba1)
- output validation: none

run_id: 52127152878
run_url: https://github.com/saturogojo777/FileBound/actions/runs/52127152878
commit: 3ab3673fa09a9e3418f88b2e9461547ebaa1f350
ref: arena/8b3dda08-filebound
emulator_api: 33
started_utc: 2026-12-27T15:04:10Z
apk_path: app/build/outputs/apk/debug/app-debug.apk
apk_size_bytes: 30326259
apk_sha256: 793f554530540d273298fb9afe889b203f9482f9683e26931b43a19db3ea2b20
build | PASS | debug APK assembled
emulator-boot | PASS | API 33 x86_64 booted in 37s
launch | PASS | app installed in 23s; home UI shows tool cards (Compress PDF visible)
fixture-push | PASS | filebound-noise-1mb.pdf sha256 on device=c4072f05b5f95ab4d6d18fcec9d9436495d27422ce2b7178d2fca1ad8769eba1 (repo=c4072f05b5f95ab4d6d18fcec9d9436495d27422ce2b7178d2fca1ad8769eba1)
navigate-compress | BLOCKED | Compress intake not reached (see shot-02-compress-tool.png)
picker-import | BLOCKED | fixture not confirmed loaded in app (see shot-03 + ui-picker-s*.xml)
compress | NOT TESTED | skipped: picker import not confirmed
save-open | NOT TESTED | skipped: compression did not complete
output-retrieve | NOT TESTED | skipped: no saved output name
original-unchanged | PASS | fixture sha256 identical after flow (c4072f05b5f95ab4d6d18fcec9d9436495d27422ce2b7178d2fca1ad8769eba1)
logcat | PASS | logcat-tail.txt + filebound-log.txt captured; FATAL=0 crash-excerpt-lines=0
