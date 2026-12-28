# FileBound functional pilot — run 52215358340

- commit: 1ed6ae356cfd16b45f650b1fae8a5975022c4ada
- emulator: Android API 33 x86_64 (pixel_4, KVM)
- fixture: filebound-photo-sample.pdf (tests/fixtures/photo-sample.pdf, sha256 33c311b895ed840d02bd79b5e4992ac4f38198b77a42981574e571384175320a)
- output validation: {"file":"tests/fixtures/photo-sample.pdf","pages":2,"encrypted":false,"bytes":300373}

run_id: 52215358340
run_url: https://github.com/saturogojo777/FileBound/actions/runs/52215358340
commit: 1ed6ae356cfd16b45f650b1fae8a5975022c4ada
ref: arena/8b3dda08-filebound
emulator_api: 33
started_utc: 2026-12-28T03:14:44Z
apk_path: app/build/outputs/apk/debug/app-debug.apk
apk_size_bytes: 30326262
apk_sha256: 3e7829f48454a7cf051c78803d16aaa26a96c35c141eda8fab43b66ed4c5324f
build | PASS | debug APK assembled
emulator-boot | PASS | API 33 x86_64 booted in 38s
launch | PASS | app installed in 25s; home UI shows tool cards (Compress PDF visible)
config | INFO | tool=split fixture=filebound-photo-sample.pdf mode=target target_kb=150
fixture-push | PASS | filebound-photo-sample.pdf sha256 on device=33c311b895ed840d02bd79b5e4992ac4f38198b77a42981574e571384175320a (repo=33c311b895ed840d02bd79b5e4992ac4f38198b77a42981574e571384175320a)
navigate-compress | PASS | tool open (Split PDF), intake reached (UI dump)
picker-import | PASS | filebound-photo-sample.pdf picked via system picker and loaded in app
cdp | INFO | DevTools socket found; page target acquired via CDP
compress-start | PASS | tapped Split PDF at 2026-12-28T03:20:10Z
compress | PASS | elapsed=5s (Ghostscript worker in WebView)
merge-save-path | INFO | blob-anchor download no-op on native; bytes via CDP method A (260907 bytes)
save-open | PASS | app reported saved as 'filebound-photo-sample-split.zip'
output-retrieve | PASS | pulled filebound-photo-sample-split.zip (260907 bytes, sha256=ec2846ae769f027efe23070500cc1b70dcad48a93a0d831396f120442efe37f9, identical_to_fixture=no); validation: {"file":"tests/fixtures/photo-sample.pdf","pages":2,"encrypted":false,"bytes":300373}
split-count | PASS | entries=2 pages=[1, 1] in=2 out=2
original-unchanged | PASS | fixture sha256 identical after flow (33c311b895ed840d02bd79b5e4992ac4f38198b77a42981574e571384175320a)
logcat | PASS | logcat-tail.txt + filebound-log.txt captured; FATAL-filebound=0 crash-excerpt-lines=24
