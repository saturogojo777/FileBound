# FileBound functional pilot — run 52889774298

- commit: d37744d91f1303b2341a5c297710b1e621a9bf25
- emulator: Android API 33 x86_64 (pixel_4, KVM)
- fixture: filebound-photo-sample.pdf (tests/fixtures/photo-sample.pdf, sha256 33c311b895ed840d02bd79b5e4992ac4f38198b77a42981574e571384175320a)
- output validation: {"file":"tests/fixtures/photo-sample.pdf","pages":2,"encrypted":false,"bytes":300373}
{"file":"pilot-out/filebound-photo-sample-target.pdf","pages":2,"encrypted":false,"bytes":59310}

run_id: 52889774298
run_url: https://github.com/saturogojo777/FileBound/actions/runs/52889774298
commit: d37744d91f1303b2341a5c297710b1e621a9bf25
ref: main
emulator_api: 33
started_utc: 2026-12-31T02:54:29Z
apk_path: app/build/outputs/apk/debug/app-debug.apk
apk_size_bytes: 31519683
apk_sha256: 5d04087961244587ea3a83f3b766d055b6af2137aeb576aa7cab45f241a8d481
build | PASS | debug APK assembled
emulator-boot | PASS | API 33 x86_64 booted in 39s
launch | PASS | app installed in 25s; home UI shows tool cards (Compress PDF visible)
config | INFO | tool=compress fixture=filebound-photo-sample.pdf mode=target target_kb=150
fixture-push | PASS | filebound-photo-sample.pdf sha256 on device=33c311b895ed840d02bd79b5e4992ac4f38198b77a42981574e571384175320a (repo=33c311b895ed840d02bd79b5e4992ac4f38198b77a42981574e571384175320a)
navigate-compress | PASS | tool open (Compress PDF), intake reached (UI dump)
picker-import | PASS | filebound-photo-sample.pdf picked via system picker and loaded in app
cdp | INFO | DevTools socket found; page target acquired via CDP
compress-start | PASS | tapped Compress at 2026-12-31T02:59:58Z
compress | PASS | elapsed=29s (Ghostscript worker in WebView)
save-open | PASS | app reported saved as 'filebound-photo-sample-target.pdf'
output-retrieve | PASS | pulled filebound-photo-sample-target.pdf (59310 bytes, sha256=55d74df2ab7f1bb704726eeb06996c2edbb3bcef6d4cfd60a365588cd46f5818, identical_to_fixture=no); validation: {"file":"tests/fixtures/photo-sample.pdf","pages":2,"encrypted":false,"bytes":300373}
{"file":"pilot-out/filebound-photo-sample-target.pdf","pages":2,"encrypted":false,"bytes":59310}
shrink | PASS | 300373 -> 59310 bytes (-80%)
original-unchanged | PASS | fixture sha256 identical after flow (33c311b895ed840d02bd79b5e4992ac4f38198b77a42981574e571384175320a)
logcat | PASS | logcat-tail.txt + filebound-log.txt captured; FATAL-filebound=0 crash-excerpt-lines=19
