# Minecraft Local Control App

Локальная Windows desktop-программа для управления Minecraft Java Server на Ubuntu по SSH в локальной сети.

## Текущий этап

**v0.2 — Plugin/Mod Manager Foundation + Loader Safety**

Приложение не является публичной web-панелью, не открывает новые публичные порты и не даёт пользователю произвольную Linux-консоль.

## Сервер по умолчанию

- Ubuntu: `192.168.0.116`
- User: `iad`
- Minecraft path: `/home/iad/minecraft/server`
- systemd service: `minecraft.service`
- Minecraft port: `25565`
- Expected Minecraft version: `26.1.2`

## Основные разделы

- Обзор
- Управление
- Логи
- Настройки
- Бэкапы
- Расширения
- Подключение

## Безопасность

- Frontend не передаёт произвольные shell-команды.
- Backend использует allowlist IPC actions.
- Ubuntu helper `/usr/local/bin/minecraftctl` принимает только заранее заданные действия.
- SSH password не сохраняется в local config.
- `.jar` upload разрешён только в `plugins/` или `mods/`.
- Path traversal запрещён через sanitize filename и helper validation.
- Restart выполняется только после отдельного подтверждения.

## Установка helper на Ubuntu

```bash
cd /path/to/minecraft-local-control-app
chmod +x scripts/install-ubuntu-helper.sh
sudo ./scripts/install-ubuntu-helper.sh
sudo -n /usr/local/bin/minecraftctl diagnostics
sudo -n /usr/local/bin/minecraftctl core-detect
```

## Windows development/build

```cmd
npm install
npm run typecheck
npm run build
npm run dist
```

## Примечание по v0.2

Если сервер Vanilla, раздел `Расширения` показывает, что плагины и моды недоступны. Это правильное поведение: установка Paper/Fabric/Forge/NeoForge — отдельный будущий этап миграции, не v0.2.
