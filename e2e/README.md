# Bundled widget browser tests

These tests drive a temporary published Experience Builder app. They do not run the Front-End Playwright suite.

Live means the runtime window at `/experience/e2e-live/`. The published config has no `__not_publish` flag. The builder Live view button is not used.

The server must already be running:

```
cd Audiom-Esri/ArcGIS/server
npm start -- --port 3000 --https_port 3001
```

The Experience Builder client must be built or watching (`npm start` in `ArcGIS/client`), so the widget runs with the Audiom runtime package installed in `ArcGIS/client/your-extensions/widgets/audiom`.

The indoor rules, sounds, speech strings and legend icons come from the Front-End dev server on port 3002 (`npm run dev` in Audiom-Front-End). `AUDIOM_ASSET_BASE_URL` points the fixture at another one.

Then, from the workspace root:

```
node Audiom-Front-End/node_modules/@playwright/test/cli.js test --config Audiom-Esri/e2e/playwright.config.cjs
```

Setup writes `ArcGIS/server/public/apps/e2e-live/` and teardown deletes it. That folder is gitignored. The fixture uses the public Esri Building web map and does not store an API key.

The suite drives the runtime's viewer over the Esri map: its header, main menu, legend (Data Sources and Levels), keyboard commands and speech log, the Esri layer and view it moves, and the mouse on the Esri map.