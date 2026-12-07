# panther-custom-columns

This plugin adds config-driven event columns to Panther's server schema and
console grid. It also provides an admin-only editor for the column configuration.
No columns are added unless they are listed in the configuration file.

## Requirements

Use a Panther Core checkout with the generic plugin hooks **and** the column
extension APIs: `alerts.addColumnDefinitions`,
`alerts.migrateColumnDefinitions`, and `Field.extend`. The reduced PR1 worktree
requires the additional column-support changes; generic plugin hooks alone are
not sufficient. The server must also propagate plugin columns on event updates.

See Panther Core's `README.plugins.md` and `README.build.md` for the plugin
contract and the base application build. Plugins run with the service's
permissions: install only code you trust.

## Column configuration

Create a YAML array in a file accessible to both services. The repository
contains an example at `configs/custom_columns.yml.example`; an empty list is
written as `[]`. For example:

```yaml
- name: environment
  type: String
  priority: C
  label: Environment
  help: Deployment environment this event originated from
  width: 80
  idx: true
  default: ''
  view:
    priority: 25
    default: true
```

Supported fields include:

- `name`: unique column name, distinct from existing Panther columns.
- `type`: `String`, `Number`, `Boolean`, or `Date`.
- `priority`: `M` (mandatory), `S` (should have), or `C` (optional).
- `label`, `label_shrt`, `alias`, `help`, `width`, and `min`: display and
  field metadata.
- `idx` or `uniq`: request an index or unique index.
- `default`: value used for new documents and to backfill existing documents
  that do not have the field.
- `view.default`: include the field in the default grid.
- `view.priority`: view metadata; the default grid currently appends plugin
  columns in configuration order.

The HTTP monitor currently accepts string values for additional event fields.
Use an ingestion path and values compatible with the column's type.

## Install the packaged plugin

Each pull request merged into `main` creates a [GitHub release](https://github.com/adammcdonagh/panther-custom-columns/releases)
with a prebuilt npm tarball. Choose a release and install its tarball in the
Panther Core workspaces that use the plugin. For example, from the Panther
Core repository root, replace `<merge-commit-sha>` with the full SHA in the
release tag:

```sh
PLUGIN_URL='https://github.com/adammcdonagh/panther-custom-columns/releases/download/build-<merge-commit-sha>/panther-custom-columns-1.0.0.tgz'
npm install --workspace=oa-event-console --save-exact --ignore-scripts "$PLUGIN_URL"
npm install --workspace=oa-event-server --save-exact --ignore-scripts "$PLUGIN_URL"
npm ci --ignore-scripts
```

Use the asset filename shown in the chosen release if the package version has
changed. Commit the service manifests and root `package-lock.json` in your
deployment's source tree. The release tag pins the build to its merge commit.
The tarball includes compiled code and admin views; no plugin build is needed
when installing it.

### Build from source

With Node.js 24 and npm, from a checkout of the desired plugin commit:

```sh
npm ci
npm run build
npm pack
```

The resulting tarball contains `lib/index.js` and the admin views. Build it
again after changing plugin code. `lib/` is not tracked in Git, and this
package does not build it during installation. A Git checkout alone therefore
is not an installable runtime package. In particular, Panther's Docker builder
uses `npm ci --ignore-scripts`; do not rely on it to compile this plugin.

## Configure both services

Install the packaged plugin and its dependencies where both services can resolve
`panther-custom-columns`. Declare the same column file in each service:

Console `config.yml`:

```yaml
plugins:
  - package: panther-custom-columns
    config: /etc/panther/custom-columns.yml
```

Server `server.ini`, before any INI section such as `[db]`:

```ini
plugins = [{"package":"panther-custom-columns","config":"/etc/panther/custom-columns.yml"}]
```

Use the actual absolute path for your deployment. Relative plugin config paths
are resolved from each service's working directory, not from its config file.
Both services must read the same definitions. The console process also needs
write access to the file if the admin editor is used.

At server startup, the plugin registers columns, creates requested indexes,
and backfills missing defaults. Migration errors prevent startup. The admin
editor saves the YAML file; restart **both** services to apply changes. Removing
a definition does not remove existing MongoDB fields or indexes.

### Docker

Install the release tarball in the service workspaces as described above, then
build the images from the Panther Core repository root with
`npm run build:docker`. The build includes the plugin and its runtime dependencies.
Panther does not install plugins at container startup:
`PANTHER_PLUGIN_INSTALL` is not supported.

The stock Docker entrypoints read `/app/config.yml` and
`/app/etc/server.ini`; `OA_CONSOLE_CONFIG_FILE` and `OA_SERVER_CONFIG_FILE`
do not override them in this PR. Use deployment-specific copies of Panther's
`packages/oa-event-console/docker/config.yml` and
`packages/oa-event-server/etc/server.ini.dist`, add the declarations above,
and mount the copies and the shared column file into the containers. For
example, merge this into a deployment-specific Compose file:

```yaml
services:
  event-console:
    volumes:
      - ./deploy/console-config.yml:/app/config.yml:ro
      - ./deploy/custom-columns.yml:/etc/panther/custom-columns.yml
  event-server:
    volumes:
      - ./deploy/server.ini:/app/etc/server.ini:ro
      - ./deploy/custom-columns.yml:/etc/panther/custom-columns.yml:ro
```

The file must be writable by the console container's `app` user (UID 1001
by default) for admin saves. Adjust ownership and permissions for your deployment. The
stock development Compose file and its published ports are intended for
development, not an unsecured public deployment.

### Running from source

Build Panther and this plugin as described above. For sibling checkouts, Node
can resolve the built plugin without adding it to Panther's dependencies:

```sh
export NODE_PATH=/absolute/path/to/parent-of-panther-custom-columns
```

Prepare console and server config files from Panther's own local configuration
files and add the declarations above, pointing at the same absolute YAML path.
Start the services from their Panther package directories, using the supported
config options:

```sh
# From packages/oa-event-server:
npm start -- --configfile /absolute/path/to/server.ini

# From packages/oa-event-console, in a separate terminal with NODE_PATH set:
OA_CONFIG_FILE=/absolute/path/to/console-config.yml npm start
```

MongoDB must be available to both services. Follow Panther's local setup
instructions for its database, built assets, and initial user. Once running,
open the console and check **Admin → Custom Columns** and the event grid.
An HTTP event containing `environment` can be submitted using the API-key
instructions in Panther's `README.build.md`.
