# FileBound functional pilot — run 52206570640

- commit: 1490c9d1aa88f1443fbba9e1686e1e35e0429c64
- emulator: Android API 33 x86_64 (pixel_4, KVM)
- fixture: filebound-photo-sample.pdf (tests/fixtures/photo-sample.pdf, sha256 33c311b895ed840d02bd79b5e4992ac4f38198b77a42981574e571384175320a)
- output validation: {"file":"tests/fixtures/photo-sample.pdf","pages":2,"encrypted":false,"bytes":300373}
{"file":"pilot-out/filebound-photo-sample-target.pdf","pages":2,"encrypted":false,"bytes":59310}

run_id: 52206570640
run_url: https://github.com/saturogojo777/FileBound/actions/runs/52206570640
commit: 1490c9d1aa88f1443fbba9e1686e1e35e0429c64
ref: arena/8b3dda08-filebound
emulator_api: 33
started_utc: 2026-12-28T02:03:14Z
apk_path: app/build/outputs/apk/debug/app-debug.apk
apk_size_bytes: 30326258
apk_sha256: b04aa6888ddaeb295323de85c3e70bb2a35347c03a5be65e376cd8a58deb837b
build | PASS | debug APK assembled
emulator-boot | PASS | API 33 x86_64 booted in 36s
launch | PASS | app installed in 18s; home UI shows tool cards (Compress PDF visible)
config | INFO | fixture=filebound-photo-sample.pdf mode=target target_kb=150
fixture-push | PASS | filebound-photo-sample.pdf sha256 on device=33c311b895ed840d02bd79b5e4992ac4f38198b77a42981574e571384175320a (repo=33c311b895ed840d02bd79b5e4992ac4f38198b77a42981574e571384175320a)
navigate-compress | PASS | Compress tool open, intake reached (UI dump)
picker-import | PASS | filebound-photo-sample.pdf picked via system picker and loaded in app
cdp | INFO | DevTools socket found; page target acquired via CDP
compress-start | PASS | tapped Compress at 2026-12-28T02:08:19Z
compress | PASS | elapsed=26s (Ghostscript worker in WebView)
save-open | PASS | app reported saved as 'filebound-photo-sample-target.pdf'
output-retrieve | PASS | pulled filebound-photo-sample-target.pdf (59310 bytes, sha256=a6d004294607d7126eda20e133bba034af83cd95efca4351f82f3ec03a2fb544, identical_to_fixture=no); validation: {"file":"tests/fixtures/photo-sample.pdf","pages":2,"encrypted":false,"bytes":300373}
{"file":"pilot-out/filebound-photo-sample-target.pdf","pages":2,"encrypted":false,"bytes":59310}
shrink | PASS | 300373 -> 59310 bytes (-80%)
original-unchanged | PASS | fixture sha256 identical after flow (33c311b895ed840d02bd79b5e4992ac4f38198b77a42981574e571384175320a)
logcat | PASS | logcat-tail.txt + filebound-log.txt captured; FATAL-filebound=0 crash-excerpt-lines=19
