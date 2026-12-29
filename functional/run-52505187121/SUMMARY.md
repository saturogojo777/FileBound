# FileBound functional pilot — run 52505187121

- commit: 5f8e29fd81dc1d7f115ec0a22a28ae879a9f3138
- emulator: Android API 33 x86_64 (pixel_4, KVM)
- fixture: filebound-sample.pdf (tests/fixtures/sample.pdf, sha256 010b61e80ebbde3f000072f61dc43befd3b0361ea0015e111b87dabe2c4a9c4e)
- output validation: none

run_id: 52505187121
run_url: https://github.com/saturogojo777/FileBound/actions/runs/52505187121
commit: 5f8e29fd81dc1d7f115ec0a22a28ae879a9f3138
ref: main
emulator_api: 33
started_utc: 2026-12-29T10:59:49Z
apk_path: app/build/outputs/apk/debug/app-debug.apk
apk_size_bytes: 30891021
apk_sha256: 7af733db0eb2fb4c94b060c4fd64dcc3d39c47588892fce5c8f8fafd12c276ce
build | PASS | debug APK assembled
emulator-boot | PASS | API 33 x86_64 booted in 39s
launch | PASS | app installed in 27s; home UI shows tool cards (Compress PDF visible)
config | INFO | tool=split fixture=filebound-sample.pdf mode=target target_kb=150
fixture-push | PASS | filebound-sample.pdf sha256 on device=010b61e80ebbde3f000072f61dc43befd3b0361ea0015e111b87dabe2c4a9c4e (repo=010b61e80ebbde3f000072f61dc43befd3b0361ea0015e111b87dabe2c4a9c4e)
navigate-compress | PASS | tool open (Split PDF), intake reached (UI dump)
picker-import | PASS | filebound-sample.pdf picked via system picker and loaded in app
cdp | INFO | DevTools socket found; page target acquired via CDP
compress-start | PASS | tapped Split PDF at 2026-12-29T11:04:50Z
compress | PASS | elapsed=6s (Ghostscript worker in WebView)
save-open | FAIL | no save confirmation after ↓ Download all as ZIP + share-sheet dismiss (see shot-07-after-open.png)
output-retrieve | NOT TESTED | skipped: no saved output name
split-count | NOT TESTED | skipped: no retrieved output
original-unchanged | PASS | fixture sha256 identical after flow (010b61e80ebbde3f000072f61dc43befd3b0361ea0015e111b87dabe2c4a9c4e)
logcat | PASS | logcat-tail.txt + filebound-log.txt captured; FATAL-filebound=0 crash-excerpt-lines=24
