---
name: ym-build-verify
description: >-
  Runs zero-token invariant checks, MSVC cargo test/build verification, and
  summarizes noisy build/test logs cheaply. Use after code changes in crates/ or
  src-tauri/, or when verifying Windows/Android/iOS builds.
---

# YM Build & Verify

## Шаг 1 — Быстрая проверка инвариантов (0 токенов)
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/check-invariants.ps1 -Scope diff
```
При изменении конфигов/зависимостей/DSP/Discord запускай `-Scope full`.

## Шаг 2 — Сборка и тесты на Windows (MSVC)
Команды `cargo test --workspace` и `cargo build -p ym-tauri` запускать в среде MSVC (`vcvars64.bat` / Developer PowerShell for VS x64).

Чтобы многотысячные логи `cargo` не засоряли главный контекст:
- Для крупных прогонов или при ошибках компиляции запускай через `invoke_subagent` (с `Model: "flash"` и правами команд, если создан runner) или перенаправляй вывод в файл во временный scratch и возвращай только:
  - Статус: `PASS` или `FAIL`.
  - Упавшие тесты (только имя + причина в 1–2 строки).
  - Первые 10 уникальных ошибок компиляции (`error[...]` + `file:line`).
  - Итог до 20 строк.

## Мобильные сборки (кратко)
- Android ARM64: см. `README.md` (JDK 17, NDK `28.2.13676358`, статический OpenSSL 3.6.3, `cargo tauri android build --target aarch64 --apk --ci`).
- iOS: `.github/workflows/ios.yml` (`cargo tauri ios build --target aarch64 --no-sign --ci` на `macos-latest`).
