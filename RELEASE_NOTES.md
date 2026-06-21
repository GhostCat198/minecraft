# Minecraft Local Control App v0.3.3

Hotfix release for Windows black screen / renderer load failure.

## Fix

- Renderer assets now use relative Vite paths for Electron `file://` loading.
- Added visible boot fallback and debug scripts.
- Added renderer diagnostics log.

## Use on Windows

Run:

```cmd
fix-black-screen.cmd
```

If the issue remains:

```cmd
run-debug.cmd
```

Then send the Console error and `renderer.log`.
