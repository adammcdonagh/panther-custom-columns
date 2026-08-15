/// <reference types="node" />

import fs = require('fs');
import path = require('path');
import yaml = require('js-yaml');

export interface ColumnViewDefinition {
  priority?: number;
  default?: boolean;
}

export interface CustomColumnDefinition {
  name: string;
  alias?: string;
  type?: 'String' | 'Number' | 'Date' | 'Boolean';
  priority?: 'M' | 'S' | 'C';
  label?: string;
  label_shrt?: string;
  width?: string | number;
  min?: number;
  idx?: boolean;
  uniq?: boolean;
  default?: unknown;
  help?: string;
  view?: ColumnViewDefinition;
}

export interface ServerColumnDefinition {
  name: string;
  alias?: string;
  priority: string;
  type: string;
  label: string;
  width: string;
  idx?: boolean;
  uniq?: boolean;
  default?: unknown;
}

export interface ConsoleColumnDefinition {
  name: string;
  alias?: string;
  priority: string;
  type: string;
  label: string;
  label_shrt: string;
  size: number;
  min?: number;
  help: string;
  view: ColumnViewDefinition;
}

export interface ConfigureOptions {
  configFile: string;
  packageName?: string;
}

export interface ConfigureResult {
  name: string;
  server_columns: ServerColumnDefinition[];
  console_columns: Record<string, ConsoleColumnDefinition>;
  console_default_fields: string[];
  applyServer(context: any, cb: (err?: Error | null) => void): void;
  applyConsole(context: any): void;
}

const SOCKET_READ = 'panther-custom-columns::read';
const SOCKET_SAVE = 'panther-custom-columns::save';
const SOCKET_UPDATED = 'panther-custom-columns::updated';
const FIELD_NAME = /^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*$/;
const TYPES = ['String', 'Number', 'Date', 'Boolean'];
const PRIORITIES = ['M', 'S', 'C'];

function resolveConfigPath(configFile: string): string {
  return path.resolve(process.cwd(), configFile);
}

function readColumns(configPath: string): CustomColumnDefinition[] {
  const raw = fs.readFileSync(configPath, 'utf8');
  const columns = yaml.load(raw) as CustomColumnDefinition[];

  if (!Array.isArray(columns)) {
    throw new Error('panther-custom-columns: config file must be a YAML array of column definitions: ' + configPath);
  }

  return columns;
}

function parseOptionalNumber(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return undefined;
  return parsed;
}

function parseWidth(value: unknown): string | number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const text = String(value);
  return /^\d+$/.test(text) ? Number(text) : text;
}

function parseDefaultValue(value: unknown, type: string): unknown {
  if (type === 'Number') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : value;
  }
  if (type === 'Boolean') {
    return value === true || value === 'true';
  }
  return value === undefined || value === null ? '' : value;
}

function normaliseColumn(input: any, index: number): CustomColumnDefinition {
  if (!input || typeof input !== 'object') {
    throw new Error('Column entry ' + (index + 1) + ' must be an object');
  }

  const name = String(input.name || '').trim();
  if (!FIELD_NAME.test(name)) {
    throw new Error('Column entry ' + (index + 1) + ' has an invalid name');
  }

  const type = TYPES.includes(input.type) ? input.type : 'String';
  const priority = PRIORITIES.includes(input.priority) ? input.priority : 'C';
  const column: CustomColumnDefinition = { name, type, priority };
  const optionalStringFields = ['alias', 'label', 'label_shrt', 'help'] as const;

  optionalStringFields.forEach((field) => {
    if (input[field] !== undefined && input[field] !== null && String(input[field]).trim() !== '') {
      column[field] = String(input[field]).trim();
    }
  });

  const width = parseWidth(input.width);
  if (width !== undefined) column.width = width;

  const min = parseOptionalNumber(input.min);
  if (min !== undefined) column.min = min;

  if (input.idx === true) column.idx = true;
  if (input.uniq === true) column.uniq = true;
  if (input.default_present === true) column.default = parseDefaultValue(input.default, type);

  const viewPriority = parseOptionalNumber(input.view_priority);
  column.view = {
    priority: viewPriority === undefined ? 50 : viewPriority,
    default: input.view_default !== false,
  };

  return column;
}

function writeColumns(configPath: string, inputColumns: any[]): CustomColumnDefinition[] {
  if (!Array.isArray(inputColumns)) {
    throw new Error('Columns payload must be an array');
  }

  const seen: Record<string, boolean> = {};
  const columns = inputColumns.map((input, index) => {
    const column = normaliseColumn(input, index);
    if (seen[column.name]) throw new Error('Duplicate column name: ' + column.name);
    seen[column.name] = true;
    return column;
  });

  fs.writeFileSync(configPath, yaml.dump(columns, { noRefs: true, lineWidth: 120 }), 'utf8');
  return columns;
}

function toServerColumns(columns: CustomColumnDefinition[]): ServerColumnDefinition[] {
  return columns.map((col) => {
    const def: ServerColumnDefinition = {
      name: col.name,
      priority: col.priority || 'C',
      type: col.type || 'String',
      label: col.label || col.name,
      width: String(col.width || 80),
    };
    if (col.alias !== undefined) def.alias = col.alias;
    if (col.idx !== undefined) def.idx = col.idx;
    if (col.uniq !== undefined) def.uniq = col.uniq;
    if (col.default !== undefined) def.default = col.default;
    return def;
  });
}

function toConsoleColumns(columns: CustomColumnDefinition[]): Record<string, ConsoleColumnDefinition> {
  const result: Record<string, ConsoleColumnDefinition> = {};
  columns.forEach((col) => {
    const def: ConsoleColumnDefinition = {
      name: col.name,
      priority: col.priority || 'C',
      type: col.type || 'String',
      label: col.label || col.name,
      label_shrt: col.label_shrt || col.label || col.name,
      size: Number(col.width || 80),
      help: col.help || '',
      view: col.view || { priority: 50, default: true },
    };
    if (col.alias !== undefined) def.alias = col.alias;
    if (col.min !== undefined) def.min = col.min;
    result[col.name] = def;
  });
  return result;
}

function toDefaultFields(columns: CustomColumnDefinition[]): string[] {
  return columns.filter((col) => col.view && col.view.default).map((col) => col.name);
}

function assertAdminSocket(socket: any): void {
  if (socket?.request?.user?.group !== 'admin') {
    throw new Error('Admin access required');
  }
}

function registerSocketRoutes(SocketIO: any, configPath: string, getColumns: () => CustomColumnDefinition[], setColumns: (columns: CustomColumnDefinition[]) => void): void {
  if (!SocketIO || typeof SocketIO.route_return !== 'function') return;

  SocketIO.route_return(SOCKET_READ, function (socket: any) {
    assertAdminSocket(socket);
    return { columns: getColumns(), restartRequired: false };
  });

  SocketIO.route_return(SOCKET_SAVE, function (socket: any, data: any) {
    assertAdminSocket(socket);
    const columns = writeColumns(configPath, data && data.columns);
    setColumns(columns);
    if (SocketIO.io && typeof SocketIO.io.emit === 'function') SocketIO.io.emit(SOCKET_UPDATED);
    return { columns, restartRequired: true };
  });
}

function adminSectionHtml(): string {
  return `
<div id="panther-custom-columns-admin" class="panther-custom-columns-admin">
  <style>
    .panther-custom-columns-admin .column-editor { border-top: 1px solid #555; padding: 12px 0; }
    .panther-custom-columns-admin .column-editor:first-child { border-top: 0; padding-top: 0; }
    .panther-custom-columns-admin .column-editor-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
    .panther-custom-columns-admin .column-editor-header strong { font-size: 14px; }
    .panther-custom-columns-admin .field-grid { display: grid; gap: 10px 12px; }
    .panther-custom-columns-admin .primary-fields { grid-template-columns: minmax(130px, 1fr) minmax(130px, 1fr) minmax(100px, 0.7fr) minmax(60px, 0.35fr) minmax(75px, 0.5fr) minmax(220px, 1.4fr); }
    .panther-custom-columns-admin .secondary-fields { grid-template-columns: minmax(130px, 1fr) repeat(3, minmax(80px, 0.6fr)) minmax(120px, 0.8fr); }
    .panther-custom-columns-admin .secondary-fields .field-control { justify-self: start; }
    .panther-custom-columns-admin .field-control { min-width: 0; }
    .panther-custom-columns-admin .field-control label { display: block; margin-bottom: 4px; font-weight: bold; }
    .panther-custom-columns-admin input[type="text"],
    .panther-custom-columns-admin input[type="number"],
    .panther-custom-columns-admin select { min-width: 60px; width: 100%; }
    .panther-custom-columns-admin input[name="name"],
    .panther-custom-columns-admin input[name="label"],
    .panther-custom-columns-admin input[name="help"] { max-width: none; }
    .panther-custom-columns-admin input[name="width"],
    .panther-custom-columns-admin input[name="view_priority"] { max-width: 56px; }
    .panther-custom-columns-admin input[type="checkbox"] { width: 1.5rem; height: 1.5rem; margin: 0 auto; display: block; cursor: pointer; }
    .panther-custom-columns-admin .default-wrap { display: flex; gap: 4px; align-items: center; }
    .panther-custom-columns-admin .secondary-fields input[type="checkbox"] { margin: 0; }
    .panther-custom-columns-admin .default-wrap input[type="text"] { max-width: 80px; }
    .panther-custom-columns-admin .column-help { min-width: 200px; white-space: normal; }
    .panther-custom-columns-admin .message { margin-top: 8px; }
    .panther-custom-columns-admin details { margin-bottom: 10px; font-size: 12px; }
    .panther-custom-columns-admin details summary { cursor: pointer; color: #888; list-style: none; }
    .panther-custom-columns-admin details summary::-webkit-details-marker { display: none; }
    .panther-custom-columns-admin details summary::before { content: '\\25B6'; display: inline-block; margin-right: 5px; }
    .panther-custom-columns-admin details[open] summary::before { content: '\\25BC'; }
    .panther-custom-columns-admin .field-reference { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 4px 12px; margin-top: 6px; }
    .panther-custom-columns-admin .field-reference dt,
    .panther-custom-columns-admin .field-reference dd { margin: 0; }
    .panther-custom-columns-admin .field-reference dt { font-weight: bold; }
    @media (max-width: 1100px) {
      .panther-custom-columns-admin .primary-fields { grid-template-columns: repeat(3, minmax(0, 1fr)); }
      .panther-custom-columns-admin .secondary-fields { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    }
    @media (max-width: 650px) {
      .panther-custom-columns-admin .primary-fields,
      .panther-custom-columns-admin .secondary-fields { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
  </style>
  <p class="help-block">Changes are saved to the plugin YAML file. Restart the event server and console to apply schema and grid changes.</p>
  <details>
    <summary>Field reference</summary>
    <dl class="field-reference">
      <dt>Name</dt><dd>MongoDB field name and rules DSL key (required)</dd>
      <dt>Label</dt><dd>Full column header shown in the grid and column selector</dd>
      <dt>Type</dt><dd>String | Number | Date | Boolean (default: String)</dd>
      <dt>Priority</dt><dd>M (must) | S (should) | C (optional, default)</dd>
      <dt>Width</dt><dd>Column width in pixels (default: 80)</dd>
      <dt>Default</dt><dd>Tick to enable a value backfilled into existing documents on first startup</dd>
      <dt>Index</dt><dd>Create a MongoDB index - recommended for fields used in filters</dd>
      <dt>Unique</dt><dd>Create a unique MongoDB index</dd>
      <dt>Visible</dt><dd>Show column by default in the event grid</dd>
      <dt>Column Order</dt><dd>Position in the column selector list (lower number = higher up)</dd>
      <dt>Help</dt><dd>Tooltip shown next to the column in the column selector</dd>
    </dl>
  </details>
  <div class="column-editors"></div>
  <button type="button" class="btn btn-primary add-column">Add Column</button>
  <button type="button" class="btn btn-success save-columns">Save Columns</button>
  <span class="message"></span>
</div>
<script>
(function () {
  function ready(fn) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn);
    else fn();
  }

  ready(function () {
    var root = document.getElementById('panther-custom-columns-admin');
    if (!root || root.getAttribute('data-bound') === 'true') return;
    root.setAttribute('data-bound', 'true');

    var editors = root.querySelector('.column-editors');
    var message = root.querySelector('.message');

    function setMessage(text, className) {
      message.className = 'message ' + (className || '');
      message.textContent = text || '';
    }

    function option(value, label, selected) {
      var opt = document.createElement('option');
      opt.value = value;
      opt.textContent = label || value;
      opt.selected = selected === value;
      return opt;
    }

    function input(name, value, type, className) {
      var el = document.createElement('input');
      el.className = 'form-control input-sm ' + (className || '');
      el.name = name;
      el.type = type || 'text';
      if (type === 'checkbox') el.checked = !!value;
      else el.value = value == null ? '' : value;
      return el;
    }

    function addField(grid, label, child) {
      var wrapper = document.createElement('div');
      wrapper.className = 'field-control';
      var labelEl = document.createElement('label');
      labelEl.textContent = label;
      wrapper.appendChild(labelEl);
      wrapper.appendChild(child);
      grid.appendChild(wrapper);
      return wrapper;
    }

    function addColumnRow(column) {
      column = column || {};
      var editor = document.createElement('section');
      editor.className = 'column-editor';

      var editorHeader = document.createElement('div');
      editorHeader.className = 'column-editor-header';
      var editorTitle = document.createElement('strong');
      editorTitle.textContent = 'Column ' + (editors.querySelectorAll('.column-editor').length + 1);
      editorHeader.appendChild(editorTitle);

      var remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'btn btn-danger btn-sm remove-column';
      remove.textContent = 'Remove';
      editorHeader.appendChild(remove);
      editor.appendChild(editorHeader);

      var primaryFields = document.createElement('div');
      primaryFields.className = 'field-grid primary-fields';
      addField(primaryFields, 'Name', input('name', column.name));
      addField(primaryFields, 'Label', input('label', column.label));

      var type = document.createElement('select');
      type.className = 'form-control input-sm';
      type.name = 'type';
      ['String', 'Number', 'Date', 'Boolean'].forEach(function (item) { type.appendChild(option(item, item, column.type || 'String')); });
      addField(primaryFields, 'Type', type);

      var priority = document.createElement('select');
      priority.className = 'form-control input-sm';
      priority.name = 'priority';
      ['M', 'S', 'C'].forEach(function (item) { priority.appendChild(option(item, item, column.priority || 'C')); });
      addField(primaryFields, 'Priority', priority);

      addField(primaryFields, 'Width', input('width', column.width));

      addField(primaryFields, 'Help', input('help', column.help, 'text', 'column-help'));
      editor.appendChild(primaryFields);

      var secondaryFields = document.createElement('div');
      secondaryFields.className = 'field-grid secondary-fields';

      var defaultWrap = document.createElement('div');
      defaultWrap.className = 'default-wrap';
      defaultWrap.appendChild(input('default_present', Object.prototype.hasOwnProperty.call(column, 'default'), 'checkbox'));
      defaultWrap.appendChild(input('default', column.default));
      addField(secondaryFields, 'Default', defaultWrap);

      addField(secondaryFields, 'Index', input('idx', column.idx, 'checkbox'));

      addField(secondaryFields, 'Unique', input('uniq', column.uniq, 'checkbox'));

      var view = column.view || {};
      addField(secondaryFields, 'Visible', input('view_default', view.default !== false, 'checkbox'));

      addField(secondaryFields, 'Column Order', input('view_priority', view.priority == null ? 50 : view.priority, 'number'));

      editor.appendChild(secondaryFields);
      editors.appendChild(editor);
    }

    function rowValue(editor) {
      var get = function (name) { return editor.querySelector('[name="' + name + '"]'); };
      return {
        name: get('name').value,
        label: get('label').value,
        type: get('type').value,
        priority: get('priority').value,
        width: get('width').value,
        default_present: get('default_present').checked,
        default: get('default').value,
        idx: get('idx').checked,
        uniq: get('uniq').checked,
        view_default: get('view_default').checked,
        view_priority: get('view_priority').value,
        help: get('help').value
      };
    }

    function render(columns) {
      editors.innerHTML = '';
      (columns || []).forEach(addColumnRow);
    }

    if (typeof socket === 'undefined') {
      setMessage('Socket connection is not available.', 'text-danger');
      return;
    }

    socket.on('panther-custom-columns::updated', function () {
      setMessage('Custom column config was updated. Restart Panther services to apply it.', 'text-warning');
    });

    socket.emit('panther-custom-columns::read', {}, function (error, response) {
      if (error) return setMessage(String(error), 'text-danger');
      render(response.columns || []);
    });

    root.querySelector('.add-column').addEventListener('click', function () { addColumnRow({ type: 'String', priority: 'C', view: { priority: 50, default: true } }); });
    editors.addEventListener('click', function (event) {
      if (event.target && event.target.classList.contains('remove-column')) {
        var editor = event.target.closest('.column-editor');
        if (editor) editor.remove();
      }
    });
    root.querySelector('.save-columns').addEventListener('click', function () {
      var columnEditors = Array.prototype.slice.call(editors.querySelectorAll('.column-editor'));
      var columns = columnEditors.map(rowValue);
      setMessage('Saving...', 'text-info');
      socket.emit('panther-custom-columns::save', { columns: columns }, function (error, response) {
        if (error) return setMessage(String(error), 'text-danger');
        render(response.columns || []);
        setMessage('Saved. Restart the event server and console to apply these columns.', 'text-success');
      });
    });
  });
})();
</script>`;
}

export function configure(options: ConfigureOptions): ConfigureResult {
  const resolved = resolveConfigPath(options.configFile);
  let columns = readColumns(resolved);

  return {
    name: options.packageName || 'panther-custom-columns',
    server_columns: toServerColumns(columns),
    console_columns: toConsoleColumns(columns),
    console_default_fields: toDefaultFields(columns),
    applyServer(context, cb) {
      const serverColumns = toServerColumns(columns);
      context.alerts.addColumnDefinitions(serverColumns);
      context.alerts.migrateColumnDefinitions(serverColumns, cb);
    },
    applyConsole(context) {
      context.Field.extend(toConsoleColumns(columns), toDefaultFields(columns));
      registerSocketRoutes(context.SocketIO, resolved, () => columns, (nextColumns) => {
        columns = nextColumns;
      });
      if (typeof context.registerAdminSection === 'function') {
        context.registerAdminSection({
          id: 'panther-custom-columns-admin-section',
          anchor: 'panther_columns_custom',
          title: 'Custom Columns',
          help: 'Manage custom event columns. Changes are saved to the plugin YAML file. Requires a server and console restart to take effect.',
          template: path.resolve(__dirname, '../views/admin-section.pug'),
        });
      }
    },
  };
}
