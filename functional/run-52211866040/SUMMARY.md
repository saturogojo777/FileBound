# FileBound functional pilot — run 52211866040

- commit: 50b622ab75fa7e50ccd88a32f5023f9d0a5c570d
- emulator: Android API 33 x86_64 (pixel_4, KVM)
- fixture: filebound-photo-sample.pdf (tests/fixtures/photo-sample.pdf, sha256 33c311b895ed840d02bd79b5e4992ac4f38198b77a42981574e571384175320a)
- output validation: none

run_id: 52211866040
run_url: https://github.com/saturogojo777/FileBound/actions/runs/52211866040
commit: 50b622ab75fa7e50ccd88a32f5023f9d0a5c570d
ref: arena/8b3dda08-filebound
emulator_api: 33
started_utc: 2026-12-28T02:46:03Z
apk_path: app/build/outputs/apk/debug/app-debug.apk
apk_size_bytes: 30326259
apk_sha256: 1ce643b47d1ebf2d32efcfe8636d89634b0752dfc01627a548f3df93233d8c38
build | PASS | debug APK assembled
emulator-boot | PASS | API 33 x86_64 booted in 44s
launch | PASS | app installed in 20s; home UI shows tool cards (Compress PDF visible)
config | INFO | tool=merge fixture=filebound-photo-sample.pdf mode=target target_kb=150
fixture-push | PASS | filebound-photo-sample.pdf sha256 on device=33c311b895ed840d02bd79b5e4992ac4f38198b77a42981574e571384175320a (repo=33c311b895ed840d02bd79b5e4992ac4f38198b77a42981574e571384175320a)
merge-fixture-push | PASS | filebound-sample.pdf sha256 on device=010b61e80ebbde3f000072f61dc43befd3b0361ea0015e111b87dabe2c4a9c4e (repo=010b61e80ebbde3f000072f61dc43befd3b0361ea0015e111b87dabe2c4a9c4e)
navigate-compress | PASS | tool open (Merge PDF), intake reached (UI dump)
picker-import | PASS | filebound-photo-sample.pdf picked via system picker and loaded in app
cdp | INFO | DevTools socket found; page target acquired via CDP
compress-start | PASS | tapped Merge PDFs at 2026-12-28T02:51:25Z
compress | PASS | elapsed=6s (Ghostscript worker in WebView)
save-open | FAIL | no save confirmation after Save a copy + share-sheet dismiss (see shot-07-after-open.png)
output-retrieve | NOT TESTED | skipped: no saved output name
merge-count | NOT TESTED | skipped: no retrieved output
original-unchanged | PASS | fixture sha256 identical after flow (33c311b895ed840d02bd79b5e4992ac4f38198b77a42981574e571384175320a)
logcat | PASS | logcat-tail.txt + filebound-log.txt captured; FATAL-filebound=0 crash-excerpt-lines=24
