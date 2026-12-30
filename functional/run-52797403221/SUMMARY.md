# FileBound functional pilot — run 52797403221

- commit: 391d6163d372d2e89f9c7a0649603a00d586a229
- emulator: Android API 33 x86_64 (pixel_4, KVM)
- fixture: filebound-photo-sample.pdf (tests/fixtures/photo-sample.pdf, sha256 33c311b895ed840d02bd79b5e4992ac4f38198b77a42981574e571384175320a)
- output validation: {"file":"tests/fixtures/photo-sample.pdf","pages":2,"encrypted":false,"bytes":300373}
{"file":"pilot-out/filebound-photo-sample-target.pdf","pages":2,"encrypted":false,"bytes":59310}

run_id: 52797403221
run_url: https://github.com/saturogojo777/FileBound/actions/runs/52797403221
commit: 391d6163d372d2e89f9c7a0649603a00d586a229
ref: main
emulator_api: 33
started_utc: 2026-12-30T16:59:53Z
apk_path: app/build/outputs/apk/debug/app-debug.apk
apk_size_bytes: 31519467
apk_sha256: da7c6305ee48cd855dd886b2317ec58a4b86321203c44cd699e67fb67a76ff01
build | PASS | debug APK assembled
emulator-boot | PASS | API 33 x86_64 booted in 36s
launch | PASS | app installed in 21s; home UI shows tool cards (Compress PDF visible)
config | INFO | tool=compress fixture=filebound-photo-sample.pdf mode=target target_kb=150
fixture-push | PASS | filebound-photo-sample.pdf sha256 on device=33c311b895ed840d02bd79b5e4992ac4f38198b77a42981574e571384175320a (repo=33c311b895ed840d02bd79b5e4992ac4f38198b77a42981574e571384175320a)
navigate-compress | PASS | tool open (Compress PDF), intake reached (UI dump)
picker-import | PASS | filebound-photo-sample.pdf picked via system picker and loaded in app
cdp | INFO | DevTools socket found; page target acquired via CDP
compress-start | PASS | tapped Compress at 2026-12-30T17:04:33Z
compress | PASS | elapsed=27s (Ghostscript worker in WebView)
save-open | PASS | app reported saved as 'filebound-photo-sample-target.pdf'
output-retrieve | PASS | pulled filebound-photo-sample-target.pdf (59310 bytes, sha256=e770b08c4bbfba9bd098c2d7208a404f06e20d02d1359a350a856b4ea1b45549, identical_to_fixture=no); validation: {"file":"tests/fixtures/photo-sample.pdf","pages":2,"encrypted":false,"bytes":300373}
{"file":"pilot-out/filebound-photo-sample-target.pdf","pages":2,"encrypted":false,"bytes":59310}
shrink | PASS | 300373 -> 59310 bytes (-80%)
original-unchanged | PASS | fixture sha256 identical after flow (33c311b895ed840d02bd79b5e4992ac4f38198b77a42981574e571384175320a)
logcat | PASS | logcat-tail.txt + filebound-log.txt captured; FATAL-filebound=0 crash-excerpt-lines=19
