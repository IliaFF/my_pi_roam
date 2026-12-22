# Context Fold browser checks

Use Node 26 on Linux. Inside `tests/browser`, run `npm ci --ignore-scripts` then `npm test`. Set `ROAM_MODULES` to the Roam installation's `node_modules` if different from `~/.local/share/pi/install/current/node_modules`.

This isolated Chromium test bundles the actual guard and handoff modules, uses React and the installed Base UI context menu, and stubs the Roam command registry and composer markup. It does not sign in, send model requests or exercise the production server.
