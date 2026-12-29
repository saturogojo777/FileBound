# FileBound functional pilot — run 52538576200

- commit: 195bf7e234f5e0b1a2fa6b85eb71a83e842dd6c1
- emulator: Android API 33 x86_64 (pixel_4, KVM)
- fixture: filebound-sample.pdf (tests/fixtures/sample.pdf, sha256 010b61e80ebbde3f000072f61dc43befd3b0361ea0015e111b87dabe2c4a9c4e)
- output validation: {"file":"tests/fixtures/sample.pdf","pages":3,"encrypted":false,"bytes":1816}

run_id: 52538576200
run_url: https://github.com/saturogojo777/FileBound/actions/runs/52538576200
commit: 195bf7e234f5e0b1a2fa6b85eb71a83e842dd6c1
ref: main
emulator_api: 33
started_utc: 2026-12-29T14:12:54Z
apk_path: app/build/outputs/apk/debug/app-debug.apk
apk_size_bytes: 30891019
apk_sha256: e149783fe20e5fbb6345e8ba0e7eccac274e1bef0443dc071a64ccd248e07805
build | PASS | debug APK assembled
emulator-boot | PASS | API 33 x86_64 booted in 35s
launch | PASS | app installed in 26s; home UI shows tool cards (Compress PDF visible)
config | INFO | tool=split fixture=filebound-sample.pdf mode=target target_kb=150
fixture-push | PASS | filebound-sample.pdf sha256 on device=010b61e80ebbde3f000072f61dc43befd3b0361ea0015e111b87dabe2c4a9c4e (repo=010b61e80ebbde3f000072f61dc43befd3b0361ea0015e111b87dabe2c4a9c4e)
navigate-compress | PASS | tool open (Split PDF), intake reached (UI dump)
picker-import | PASS | filebound-sample.pdf picked via system picker and loaded in app
cdp | INFO | DevTools socket found; page target acquired via CDP
compress-start | PASS | tapped Split PDF at 2026-12-29T14:17:32Z
compress | PASS | elapsed=6s (Ghostscript worker in WebView)
save-open | PASS | app reported saved as 'filebound-sample-split.zip'
output-retrieve | PASS | pulled filebound-sample-split.zip (2068 bytes, sha256=717c86c1c5553a7f87f4bfda0da94eb1e4de014ff112a5c9372a60828ab53d68, identical_to_fixture=no); validation: {"file":"tests/fixtures/sample.pdf","pages":3,"encrypted":false,"bytes":1816}
split-count | PASS | entries=3 pages=[1, 1, 1] in=3 out=3
original-unchanged | PASS | fixture sha256 identical after flow (010b61e80ebbde3f000072f61dc43befd3b0361ea0015e111b87dabe2c4a9c4e)
logcat | PASS | logcat-tail.txt + filebound-log.txt captured; FATAL-filebound=0 crash-excerpt-lines=19
