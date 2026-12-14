# AbasaPulseHost — layout integration notes

Coordinator: wire this host in `app/dashboard/layout.tsx` (do not land that edit from Agent 3).

## When to mount

- Render **after** `<Sidebar />`, only when `canManageClub && clubId`.
- On the server, call `getAbasaPulseData()`. If `!available`, render `null` (skip the host entirely).

## Positioning / stacking

- Floating widget: bottom-right with safe-area insets (`env(safe-area-inset-*)`).
- Use **`z-40`** so the pulse sits below club modals at **`z-[80]`** (e.g. Club Information).

## Persistence

- Collapsed preference lives in `sessionStorage` under `abasa-pulse:collapsed:${userId}`.
- Metrics are never persisted; only the boolean collapsed flag.
