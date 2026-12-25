---
name: ym-scout
description: >-
  Token-efficient code navigation for large files in YM Desktop (ui/app.js,
  crates/ym-core/src/engine/mod.rs, api/mod.rs, src-tauri/src/lib.rs, styles.css).
  Use when searching across multiple files or locating symbols before editing.
---

# YM Scout (экономия контекста при поиске)

Цель: не загружать целиком файлы по 1 000–12 000 строк в основной контекст.

## Порядок действий
1. Для точечного поиска по 1–2 файлам используй `Select-String` и читай узкий диапазон строк (`StartLine`/`EndLine` ±40 строк вокруг якоря).
2. Если нужен поиск по 4+ файлам или непонятно, где живёт логика — делегируй встроенному сабагенту `research` с `Model: "flash"` (или `"flash_lite"` для тривиального grep-поиска).
3. В промпте для `research` всегда требуй жёсткий формат ответа:
   - Только `path:line` и сигнатура/суть в 1 строку на находку.
   - Не более 20 строк итогового ответа.
   - Не копировать большие куски кода.
4. После получения `path:line` читай в основном треде только нужные диапазоны, которые реально будешь менять.
