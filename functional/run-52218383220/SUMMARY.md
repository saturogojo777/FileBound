# FileBound functional pilot — run 52218383220

- commit: 401751fc6232d600d91c93ae755ab62d9b3e035f
- emulator: Android API 33 x86_64 (pixel_4, KVM)
- fixture: filebound-photo-sample.pdf (tests/fixtures/photo-sample.pdf, sha256 33c311b895ed840d02bd79b5e4992ac4f38198b77a42981574e571384175320a)
- output validation: none

run_id: 52218383220
run_url: https://github.com/saturogojo777/FileBound/actions/runs/52218383220
commit: 401751fc6232d600d91c93ae755ab62d9b3e035f
ref: main
emulator_api: 33
started_utc: 2026-12-28T03:39:14Z
apk_path: app/build/outputs/apk/debug/app-debug.apk
apk_size_bytes: 30326222
apk_sha256: 537fa918db6f27dfa98890ef5b42628f9870acc29394325fcc1f2011ee052681
build | PASS | debug APK assembled
emulator-boot | PASS | API 33 x86_64 booted in 38s
launch | PASS | app installed in 9s; home UI shows tool cards (Compress PDF visible)
config | INFO | tool=split fixture=filebound-photo-sample.pdf mode=preset target_kb=150
fixture-push | PASS | filebound-photo-sample.pdf sha256 on device=33c311b895ed840d02bd79b5e4992ac4f38198b77a42981574e571384175320a (repo=33c311b895ed840d02bd79b5e4992ac4f38198b77a42981574e571384175320a)
navigate-compress | BLOCKED | Split PDF intake not reached (see shot-02-compress-tool.png)
picker-import | PASS | filebound-photo-sample.pdf picked via system picker and loaded in app
cdp | INFO | DevTools socket found; page target acquired via CDP
compress-start | PASS | tapped Split PDF at 2026-12-28T03:44:47Z
compress | BLOCKED | elapsed=426s (Ghostscript worker in WebView)
save-open | NOT TESTED | skipped: tool run did not complete
output-retrieve | NOT TESTED | skipped: no saved output name
split-count | NOT TESTED | skipped: no retrieved output
original-unchanged | PASS | fixture sha256 identical after flow (33c311b895ed840d02bd79b5e4992ac4f38198b77a42981574e571384175320a)
logcat | PASS | logcat-tail.txt + filebound-log.txt captured; FATAL-filebound=0 crash-excerpt-lines=19
