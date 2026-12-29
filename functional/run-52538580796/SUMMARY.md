# FileBound functional pilot — run 52538580796

- commit: 195bf7e234f5e0b1a2fa6b85eb71a83e842dd6c1
- emulator: Android API 33 x86_64 (pixel_4, KVM)
- fixture: filebound-photo-sample.pdf (tests/fixtures/photo-sample.pdf, sha256 33c311b895ed840d02bd79b5e4992ac4f38198b77a42981574e571384175320a)
- output validation: {"file":"tests/fixtures/photo-sample.pdf","pages":2,"encrypted":false,"bytes":300373}
{"file":"tests/fixtures/sample.pdf","pages":3,"encrypted":false,"bytes":1816}
{"file":"pilot-out/filebound-photo-sample-merged.pdf","pages":5,"encrypted":false,"bytes":301713}

run_id: 52538580796
run_url: https://github.com/saturogojo777/FileBound/actions/runs/52538580796
commit: 195bf7e234f5e0b1a2fa6b85eb71a83e842dd6c1
ref: main
emulator_api: 33
started_utc: 2026-12-29T14:18:18Z
apk_path: app/build/outputs/apk/debug/app-debug.apk
apk_size_bytes: 30891019
apk_sha256: 3b67285d4f1c4640202b0e07e0a69e1d10cdd70c67ede5e1af6a301d68996c87
build | PASS | debug APK assembled
emulator-boot | PASS | API 33 x86_64 booted in 35s
launch | PASS | app installed in 21s; home UI shows tool cards (Compress PDF visible)
config | INFO | tool=merge fixture=filebound-photo-sample.pdf mode=target target_kb=150
fixture-push | PASS | filebound-photo-sample.pdf sha256 on device=33c311b895ed840d02bd79b5e4992ac4f38198b77a42981574e571384175320a (repo=33c311b895ed840d02bd79b5e4992ac4f38198b77a42981574e571384175320a)
merge-fixture-push | PASS | filebound-sample.pdf sha256 on device=010b61e80ebbde3f000072f61dc43befd3b0361ea0015e111b87dabe2c4a9c4e (repo=010b61e80ebbde3f000072f61dc43befd3b0361ea0015e111b87dabe2c4a9c4e)
navigate-compress | PASS | tool open (Merge PDF), intake reached (UI dump)
picker-import | PASS | filebound-photo-sample.pdf picked via system picker and loaded in app
cdp | INFO | DevTools socket found; page target acquired via CDP
compress-start | PASS | tapped Merge PDFs at 2026-12-29T14:23:12Z
compress | PASS | elapsed=6s (Ghostscript worker in WebView)
merge-save-path | INFO | blob-anchor download no-op on native; bytes via CDP method A (301713 bytes)
save-open | PASS | app reported saved as 'filebound-photo-sample-merged.pdf'
output-retrieve | PASS | pulled filebound-photo-sample-merged.pdf (301713 bytes, sha256=f671ea3826f9c2922d31458d4640b711f13a9cb460fd98c0a065a90c1b83f1ef, identical_to_fixture=no); validation: {"file":"tests/fixtures/photo-sample.pdf","pages":2,"encrypted":false,"bytes":300373}
{"file":"tests/fixtures/sample.pdf","pages":3,"encrypted":false,"bytes":1816}
{"file":"pilot-out/filebound-photo-sample-merged.pdf","pages":5,"encrypted":false,"bytes":301713}
merge-count | PASS | in=2+3 out=5 pages
original-unchanged | PASS | fixture sha256 identical after flow (33c311b895ed840d02bd79b5e4992ac4f38198b77a42981574e571384175320a)
logcat | PASS | logcat-tail.txt + filebound-log.txt captured; FATAL-filebound=0 crash-excerpt-lines=19
