import assert = require('assert');
import fs = require('fs');
import os = require('os');
import path = require('path');
import yaml = require('js-yaml');

import { configure } from '../src';

const FIXTURES = path.join(__dirname, 'fixtures');

function fixture(name: string): string {
  return path.join(FIXTURES, name);
}

describe('configure()', function () {
  describe('return shape', function () {
    let result: ReturnType<typeof configure>;

    before(function () {
      result = configure({ configFile: fixture('minimal.yml') });
    });

    it('returns server_columns array', function () {
      assert.ok(Array.isArray(result.server_columns));
    });

    it('returns console_columns object', function () {
      assert.strictEqual(typeof result.console_columns, 'object');
      assert.ok(!Array.isArray(result.console_columns));
    });

    it('returns console_default_fields array', function () {
      assert.ok(Array.isArray(result.console_default_fields));
    });
  });

  describe('server_columns', function () {
    let cols: ReturnType<typeof configure>['server_columns'];

    before(function () {
      cols = configure({ configFile: fixture('minimal.yml') }).server_columns;
    });

    it('produces one entry per column', function () {
      assert.strictEqual(cols.length, 1);
    });

    it('maps name', function () {
      assert.strictEqual(cols[0].name, 'myfield');
    });

    it('maps alias', function () {
      assert.strictEqual(cols[0].alias, 'mf');
    });

    it('maps type', function () {
      assert.strictEqual(cols[0].type, 'String');
    });

    it('maps label', function () {
      assert.strictEqual(cols[0].label, 'My Field');
    });

    it('maps width as a string', function () {
      assert.strictEqual(cols[0].width, '120');
    });

    it('maps idx', function () {
      assert.strictEqual(cols[0].idx, true);
    });

    it('maps default', function () {
      assert.strictEqual(cols[0].default, '');
    });

    it('does not include console-only fields', function () {
      assert.strictEqual((cols[0] as any).label_shrt, undefined);
      assert.strictEqual((cols[0] as any).size, undefined);
      assert.strictEqual((cols[0] as any).help, undefined);
      assert.strictEqual((cols[0] as any).view, undefined);
    });
  });

  describe('console_columns', function () {
    let cols: ReturnType<typeof configure>['console_columns'];

    before(function () {
      cols = configure({ configFile: fixture('minimal.yml') }).console_columns;
    });

    it('produces one entry keyed by column name', function () {
      assert.ok(cols.myfield);
      assert.strictEqual(Object.keys(cols).length, 1);
    });

    it('maps name', function () {
      assert.strictEqual(cols.myfield.name, 'myfield');
    });

    it('maps alias', function () {
      assert.strictEqual(cols.myfield.alias, 'mf');
    });

    it('maps label', function () {
      assert.strictEqual(cols.myfield.label, 'My Field');
    });

    it('maps label_shrt', function () {
      assert.strictEqual(cols.myfield.label_shrt, 'MyF');
    });

    it('maps width to numeric size', function () {
      assert.strictEqual(cols.myfield.size, 120);
    });

    it('maps help', function () {
      assert.strictEqual(cols.myfield.help, 'A test field');
    });

    it('maps view', function () {
      assert.deepStrictEqual(cols.myfield.view, { priority: 10, default: true });
    });
  });

  describe('console_default_fields', function () {
    it('includes columns with view.default = true', function () {
      const fields = configure({ configFile: fixture('minimal.yml') }).console_default_fields;
      assert.ok(fields.includes('myfield'));
    });

    it('excludes columns with view.default = false', function () {
      const fields = configure({ configFile: fixture('multi.yml') }).console_default_fields;
      assert.ok(fields.includes('environment'));
      assert.ok(!fields.includes('usergroup'));
    });

    it('excludes columns with no view block', function () {
      const fields = configure({ configFile: fixture('defaults.yml') }).console_default_fields;
      assert.ok(!fields.includes('bare'));
    });
  });

  describe('multi-column file', function () {
    let result: ReturnType<typeof configure>;

    before(function () {
      result = configure({ configFile: fixture('multi.yml') });
    });

    it('returns all columns in server_columns', function () {
      assert.strictEqual(result.server_columns.length, 2);
    });

    it('returns all columns in console_columns', function () {
      assert.strictEqual(Object.keys(result.console_columns).length, 2);
    });

    it('preserves declaration order in server_columns', function () {
      assert.strictEqual(result.server_columns[0].name, 'environment');
      assert.strictEqual(result.server_columns[1].name, 'usergroup');
    });
  });

  describe('defaults when fields are omitted', function () {
    let result: ReturnType<typeof configure>;

    before(function () {
      result = configure({ configFile: fixture('defaults.yml') });
    });

    it('server: defaults priority to C', function () {
      assert.strictEqual(result.server_columns[0].priority, 'C');
    });

    it('server: defaults type to String', function () {
      assert.strictEqual(result.server_columns[0].type, 'String');
    });

    it('server: defaults label to name', function () {
      assert.strictEqual(result.server_columns[0].label, 'bare');
    });

    it('server: defaults width to "80"', function () {
      assert.strictEqual(result.server_columns[0].width, '80');
    });

    it('console: defaults label_shrt to label', function () {
      assert.strictEqual(result.console_columns.bare.label_shrt, 'bare');
    });

    it('console: defaults size to 80', function () {
      assert.strictEqual(result.console_columns.bare.size, 80);
    });

    it('console: defaults help to empty string', function () {
      assert.strictEqual(result.console_columns.bare.help, '');
    });

    it('console: defaults view to { priority: 50, default: true }', function () {
      assert.deepStrictEqual(result.console_columns.bare.view, { priority: 50, default: true });
    });
  });

  describe('error handling', function () {
    it('throws when the config file does not exist', function () {
      assert.throws(function () {
        configure({ configFile: fixture('nonexistent.yml') });
      }, /ENOENT/);
    });

    it('throws when the YAML root is not an array', function () {
      assert.throws(function () {
        configure({ configFile: fixture('not-an-array.yml') });
      }, /config file must be a YAML array/);
    });
  });

  describe('plugin hooks', function () {
    it('applyServer registers and migrates server columns through the provided alert loader API', function (done) {
      const plugin = configure({ configFile: fixture('minimal.yml') });
      const calls: any[] = [];
      const context = {
        alerts: {
          addColumnDefinitions(columns: any[]) {
            calls.push(['add', columns]);
          },
          migrateColumnDefinitions(columns: any[], cb: (err?: Error | null) => void) {
            calls.push(['migrate', columns]);
            cb(null);
          },
        },
      };

      plugin.applyServer(context, function (err?: Error | null) {
        assert.strictEqual(err, null);
        assert.strictEqual(calls.length, 2);
        assert.strictEqual(calls[0][0], 'add');
        assert.strictEqual(calls[1][0], 'migrate');
        assert.strictEqual(calls[0][1][0].name, 'myfield');
        assert.strictEqual(calls[1][1][0].name, 'myfield');
        done();
      });
    });

    it('applyConsole extends console fields through the provided Field API', function () {
      const plugin = configure({ configFile: fixture('minimal.yml') });
      let receivedColumns: any;
      let receivedDefaults: string[] | undefined;
      const context = {
        Field: {
          extend(columns: any, defaultFields: string[]) {
            receivedColumns = columns;
            receivedDefaults = defaultFields;
          },
        },
      };

      plugin.applyConsole(context);

      assert.strictEqual(receivedColumns.myfield.name, 'myfield');
      assert.deepStrictEqual(receivedDefaults, ['myfield']);
    });

    it('applyConsole registers a Custom Columns admin section', function () {
      const plugin = configure({ configFile: fixture('minimal.yml') });
      let section: any;

      plugin.applyConsole({
        Field: { extend() {} },
        registerAdminSection(nextSection: any) {
          section = nextSection;
        },
      });

      assert.strictEqual(section.title, 'Custom Columns');
      assert.match(section.template, /views\/admin-section\.pug$/);
      assert.ok(fs.existsSync(section.template));
    });

    it('applyConsole registers admin-only socket routes that read and write the YAML config', function () {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'panther-columns-custom-'));
      const configFile = path.join(tmpDir, 'columns.yml');
      fs.copyFileSync(fixture('minimal.yml'), configFile);

      const routes: Record<string, Function> = {};
      const emitted: string[] = [];
      const plugin = configure({ configFile });

      plugin.applyConsole({
        Field: { extend() {} },
        SocketIO: {
          route_return(name: string, handler: Function) {
            routes[name] = handler;
          },
          io: {
            emit(name: string) {
              emitted.push(name);
            },
          },
        },
      });

      const adminSocket = { request: { user: { group: 'admin' } } };
      const readResult = routes['panther-custom-columns::read'](adminSocket);
      assert.strictEqual(readResult.columns[0].name, 'myfield');

      assert.throws(function () {
        routes['panther-custom-columns::save']({ request: { user: { group: 'user' } } }, { columns: [] });
      }, /Admin access required/);

      const saveResult = routes['panther-custom-columns::save'](adminSocket, {
        columns: [
          {
            name: 'ticket_id',
            label: 'Ticket ID',
            type: 'String',
            priority: 'C',
            width: '120',
            default_present: true,
            default: '',
            idx: true,
            view_default: true,
            view_priority: '25',
          },
        ],
      });

      assert.strictEqual(saveResult.restartRequired, true);
      assert.strictEqual(saveResult.columns[0].name, 'ticket_id');
      assert.deepStrictEqual(emitted, ['panther-custom-columns::updated']);

      const clientScript = fs.readFileSync(path.join(__dirname, '../views/admin-section.js'), 'utf8');
      const clientRequests = Array.from(clientScript.matchAll(/socket\.emit\('([^']+)'/g), match => match[1]);
      assert.strictEqual(clientRequests.length, 2);
      clientRequests.forEach(name => assert.strictEqual(typeof routes[name], 'function'));
      const clientListeners = Array.from(clientScript.matchAll(/socket\.on\('([^']+)'/g), match => match[1]);
      assert.ok(clientListeners.includes(emitted[0]));

      const written = yaml.load(fs.readFileSync(configFile, 'utf8')) as any[];
      assert.strictEqual(written[0].name, 'ticket_id');
      assert.strictEqual(written[0].width, 120);
      assert.deepStrictEqual(written[0].view, { priority: 25, default: true });
    });
  });
});
