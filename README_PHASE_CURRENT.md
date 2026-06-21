# Minecraft Local Control App v0.4.1

Render Lock Phase 1 / Industrial Minecraft UI Design System + Global Shell Foundation.

## Scope

This phase does not add server features. It starts the visual migration to the approved second render direction:

- dark industrial Minecraft-inspired desktop UI;
- copper/orange ember accents;
- metal panels and heavy rectangular controls;
- expressive left navigation shell;
- large server dashboard header;
- reusable theme tokens and component states.

## Implemented

- Global CSS design-system tokens:
  - app/shell/panel backgrounds;
  - copper, ember, warning, danger, success states;
  - panel/button radii;
  - spacing scale;
  - shadow/glow system;
  - readable UI and mono text styles.
- Industrial global shell:
  - wider expressive sidebar;
  - active metal nav item;
  - server link card in sidebar;
  - themed topbar;
  - unified panels, buttons, inputs, tables, chips and logs.
- Dashboard first render-lock pass:
  - hero/server summary header;
  - CSS-rendered voxel/server illustration;
  - online/offline/port/SSH badges;
  - metrics for uptime, players, TPS placeholder, version, core, Java, OS, memory;
  - quick actions: Start, Stop, Restart, Backup, Whitelist, disabled Autostart;
  - server info card;
  - players block;
  - backup block;
  - RCON block;
  - large console/log area.
- Honest disabled nav placeholders for sections that are not implemented yet:
  - Files;
  - Worlds;
  - About.
- Existing SSH/RCON/profile/plugin/mod logic preserved.

## Not changed

- No new SSH commands.
- No new RCON actions.
- No marketplace.
- No public web panel.
- No arbitrary terminal.
- No backend architecture rewrite.

## Next step

Minecraft Local Control App v0.4.2 — Remaining Screens Render Lock + Operational UI Consistency.
