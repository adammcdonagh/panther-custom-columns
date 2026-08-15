# panther-custom-columns

Config-driven custom event columns for Panther Core. No additional custom columns are added by default. See the included custom_columns.yml.example file.

The package exposes `configure({ configFile })`, which returns a Panther plugin object with generic lifecycle hooks:

- `applyServer(context, cb)`: registers and migrates alert columns through the server extension APIs supplied in `context.alerts`.
- `applyConsole(context)`: extends console grid fields through the console extension API supplied in `context.Field`, then registers a Custom Columns admin UI and admin-only socket routes.

The core packages only load configured plugins and call these hooks. The column-specific mapping from YAML to server/console field definitions lives in this package.

# Installation

See `PLUGIN_EXETNSIONS.md` in the Panther Core repo for instructions on how to install plugins.

Example config:

### oa-event-server - server.ini

```ini
plugins = [{"package":"panther-custom-columns","config":"/configs/custom-columns.yml"}]
```

### oa-event-console - config.yml

```yaml
plugins:
  - package: panther-custom-columns
    config: ../../configs/custom-columns.yml
```

After changing `/configs/custom-columns.yml`, restart the event server and the console.

# Usage

When the plugin is loaded by the event console, the Admin page includes a **Custom Columns** section.

The UI reads the configured YAML file, lets an administrator add/edit/remove column definitions, and writes the YAML file back through the plugin socket route.

A restart of both the event server and the console is required to apply the changes.

## Column definition

Column definitions are stored in YAML format. The following fields are supported:

- `name`: the column name, which must be unique across all columns
- `type`: the column type, which must be one of `String`, `Number`, `Boolean`, `Date`, or `Object`
- `priority`: the column priority, which must be one of `M` (must), `S` (should), or `C` (could or optional)
- `label`: the column label
- `help`: the column help text
- `width`: the column width, when displayed in the UI
- `idx`: whether the column is indexed (true|false)
- `default`: the default value for the column
- `view`: a map of view-specific configuration
  - `priority`: the view-specific priority, this determines the order in which the column is displayed
  - `default`: whether the column is displayed by default in the view

# Development

You will need to build the package after each commit, and restart Panther.

Running via Docker:
You do not need to overmount Panther Core's built-in config files anymore.

This repo includes Docker-oriented config files:

- `configs/docker-config.yml`
- `configs/docker-server.ini`

Mount the plugin repo into both services so the package and its config files are available inside the containers:

```yaml
services:
  event-console:
    volumes:
      - ../panther-custom-columns:/plugins/panther-custom-columns

  event-server:
    volumes:
      - ../panther-custom-columns:/plugins/panther-custom-columns
```

Then set the runtime install target and config-file overrides.

You can put these in `.env` if you want both services to share them:

```bash
PANTHER_PLUGIN_INSTALL=["file:/plugins/panther-custom-columns"] # This tells Panther to install the plugin at startup
OA_CONSOLE_CONFIG_FILE=/plugins/panther-custom-columns/configs/docker-console-config.yml
OA_SERVER_CONFIG_FILE=/plugins/panther-custom-columns/configs/docker-server.ini
```

```bash
cd panther-core
docker compose -f build/docker-compose.yml build builder runtime
docker compose -f build/docker-compose.yml build server console monitors
docker compose -f docker-compose-development.yml up -d
```


Running locally:

You can run Panther from source without editing tracked files in `panther-core`.

This repo now includes local config examples:

- `configs/local-server.ini`
- `configs/local-config.yml`

They are intended to be used with environment-variable overrides added in Panther Core:

- `OA_SERVER_CONFIG_FILE`
- `OA_CONFIG_FILE` - For the event console

## Local prerequisites

- MongoDB reachable at `127.0.0.1:27017`
- the plugin built so `lib/index.js` exists
- the event console built so `dist.js` and frontend assets exist

If you do not have MongoDB running locally, reusing the Docker MongoDB container is sufficient:

```bash
cd panther-core
docker compose -f docker-compose-development.yml up -d mongodb
```

## Local startup

Build the plugin:

```bash
cd panther-custom-columns
npm run build
```

Build the event console once:

```bash
cd ../panther-core/packages/oa-event-console
npm run build
```

Set `NODE_PATH` to the parent directory that contains both sibling repos, so Panther can resolve `panther-custom-columns` without installing it into `panther-core`:

```bash
cd /path/to/panther-core
export NODE_PATH="$(pwd)/.."
```

Start the event server from its package directory:

```bash
cd packages/oa-event-server
OA_SERVER_CONFIG_FILE=../../../panther-custom-columns/configs/local-server.ini npm start
```

Start the event console in a second terminal:

```bash
cd /path/to/panther-core/packages/oa-event-console
OA_CONSOLE_CONFIG_FILE=../../../panther-custom-columns/configs/local-console-config.yml npm start
```

Then open `http://localhost:3001`.

## Notes

- The local config files in this repo point Panther at `../../../panther-custom-columns/configs/custom_columns.yml`, which works when you start each service from its own package directory as shown above.
- The event console local config points at the local server on `localhost:4002` and MongoDB on `127.0.0.1:27017`.
- The tested local startup path does not require editing `panther-core/packages/oa-event-server/etc/server.ini` or `panther-core/packages/oa-event-console/config.yml`.
- After changing plugin code, rebuild this package and restart Panther.

