# FileBound functional pilot — run 52124348240

The drive step did not finish writing SUMMARY.md (see job log). Partial report:

run_id: 52124348240
run_url: https://github.com/saturogojo777/FileBound/actions/runs/52124348240
commit: fd7b3556fa9ba27753b0bad8201d473a9fd0df4a
ref: arena/8b3dda08-filebound
emulator_api: 33
started_utc: 2026-12-27T14:40:56Z
apk_path: app/build/outputs/apk/debug/app-debug.apk
apk_size_bytes: 30326261
apk_sha256: 7d272757d3f5f3097d8153fe0bcd664fee2452aeea490880f1033e7cb465cb45
build | PASS | debug APK assembled
emulator-boot | BLOCKED | API 33 emulator did not finish booting in 300s (see emulator.log tail in evidence)
driver-step | BLOCKED | drive step did not complete cleanly (timeout/cancel/failure); fallback summary generated at publish
