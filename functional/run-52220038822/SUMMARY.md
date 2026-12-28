# FileBound functional pilot — run 52220038822

- commit: 401751fc6232d600d91c93ae755ab62d9b3e035f
- emulator: Android API 33 x86_64 (pixel_4, KVM)
- fixture: filebound-photo-sample.pdf (tests/fixtures/photo-sample.pdf, sha256 33c311b895ed840d02bd79b5e4992ac4f38198b77a42981574e571384175320a)
- output validation: {"file":"tests/fixtures/photo-sample.pdf","pages":2,"encrypted":false,"bytes":300373}

run_id: 52220038822
run_url: https://github.com/saturogojo777/FileBound/actions/runs/52220038822
commit: 401751fc6232d600d91c93ae755ab62d9b3e035f
ref: main
emulator_api: 33
started_utc: 2026-12-28T03:52:56Z
apk_path: app/build/outputs/apk/debug/app-debug.apk
apk_size_bytes: 30326224
apk_sha256: fdbf182eb423e183033c09c759ee21ee5eb97a82d8094c1e82e6b21d2adff6fc
build | PASS | debug APK assembled
emulator-boot | PASS | API 33 x86_64 booted in 36s
launch | PASS | app installed in 19s; home UI shows tool cards (Compress PDF visible)
config | INFO | tool=split fixture=filebound-photo-sample.pdf mode=preset target_kb=150
fixture-push | PASS | filebound-photo-sample.pdf sha256 on device=33c311b895ed840d02bd79b5e4992ac4f38198b77a42981574e571384175320a (repo=33c311b895ed840d02bd79b5e4992ac4f38198b77a42981574e571384175320a)
navigate-compress | PASS | tool open (Split PDF), intake reached (UI dump)
picker-import | PASS | filebound-photo-sample.pdf picked via system picker and loaded in app
cdp | INFO | DevTools socket found; page target acquired via CDP
compress-start | PASS | tapped Split PDF at 2026-12-28T03:57:42Z
compress | PASS | elapsed=6s (Ghostscript worker in WebView)
save-open | PASS | app reported saved as 'filebound-photo-sample-split.zip'
output-retrieve | PASS | pulled filebound-photo-sample-split.zip (260907 bytes, sha256=b68f0a0e423fb7993e15aaa2b0a711b3e7f32a09d0ad26e7c366b85309d923e7, identical_to_fixture=no); validation: {"file":"tests/fixtures/photo-sample.pdf","pages":2,"encrypted":false,"bytes":300373}
split-count | PASS | entries=2 pages=[1, 1] in=2 out=2
original-unchanged | PASS | fixture sha256 identical after flow (33c311b895ed840d02bd79b5e4992ac4f38198b77a42981574e571384175320a)
logcat | PASS | logcat-tail.txt + filebound-log.txt captured; FATAL-filebound=0 crash-excerpt-lines=19
