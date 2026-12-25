---
name: ym-diff-review
description: >-
  Token-efficient regression review of git diff against YM Desktop critical
  invariants before completing a task or commit. Use when reviewing changes.
---

# YM Diff Review

## Порядок действий
1. Сначала прогони детерминированный скрипт (0 токенов):
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/check-invariants.ps1 -Scope diff
   ```
2. Получи только список файлов и diff (`git diff --stat; git diff`). Не перечитывай целые файлы без необходимости.
3. При большом diff (>150 строк) делегируй чеклист-ревью сабагенту `research` на `Model: "flash"` с жёстким лимитом ответа: до 15 пунктов `severity | file:line | issue`.
4. Чеклист (то, что не ловит скрипт):
   - Очередь `self.queue` / `wave_active` не сбрасывается при просмотре разделов (`ViewTracksLoaded` / `browseTracks`).
   - В `ui/app.js` нет вставки недоверенных строк через `innerHTML` и новые `requestAnimationFrame` уважают `isWindowVisible()`.
   - В `ym-core` нет новых `.unwrap()`/`.expect()` в рантайме (при `panic = "abort"`).
   - Модели API сохраняют `#[serde(default)]` и `Option<T>` для потенциально отсутствующих полей.
   - При изменении архитектуры/контрактов при необходимости отметь, что пора обновить `PROJECT_CONTEXT.md`.
