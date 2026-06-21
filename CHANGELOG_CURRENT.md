# CHANGELOG_CURRENT — v0.4.1

## Added

- Industrial Minecraft UI design-system foundation.
- Global theme tokens in `src/renderer/styles/app.css`.
- New dashboard component: `IndustrialDashboard`.
- CSS-rendered voxel/server illustration for the dashboard hero.
- Sidebar server status card.
- Honest disabled placeholders for shell sections planned for later render-lock passes.
- UI asset strategy note in `src/renderer/assets/ui-theme/README.md`.

## Changed

- App shell moved from green generic admin styling to copper/metal desktop utility styling.
- Dashboard now has a large hero, metrics, action deck, player summary, backup summary, RCON summary and large log console.
- Existing panels, tables, inputs, chips, notices and log console now use the shared industrial style.
- Package version bumped to `0.4.1`.

## Safety

- No server-side capability was added.
- No raw RCON console was added.
- No raw Linux terminal was added.
- Existing confirm/disabled/busy states remain in place.
