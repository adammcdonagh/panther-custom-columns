(function () {
  function ready(fn) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn);
    else fn();
  }

  ready(function () {
    var root = document.getElementById('panther-columns-custom-admin');
    if (!root || root.getAttribute('data-bound') === 'true') return;
    root.setAttribute('data-bound', 'true');

    var editors = root.querySelector('.column-editors');
    var template = root.querySelector('.column-editor-template');
    var message = root.querySelector('.message');

    function setMessage(text, className) {
      message.className = 'message ' + (className || '');
      message.textContent = text || '';
    }

    function field(editor, name) {
      return editor.querySelector('[name="' + name + '"]');
    }

    function addColumnRow(column) {
      column = column || {};
      var editor = template.content.firstElementChild.cloneNode(true);
      var view = column.view || {};
      editor.querySelector('.column-editor-title').textContent = 'Column ' + (editors.querySelectorAll('.column-editor').length + 1);
      field(editor, 'name').value = column.name || '';
      field(editor, 'label').value = column.label || '';
      field(editor, 'type').value = column.type || 'String';
      field(editor, 'priority').value = column.priority || 'C';
      field(editor, 'width').value = column.width == null ? '' : column.width;
      field(editor, 'help').value = column.help || '';
      field(editor, 'default_present').checked = Object.prototype.hasOwnProperty.call(column, 'default');
      field(editor, 'default').value = column.default == null ? '' : column.default;
      field(editor, 'idx').checked = !!column.idx;
      field(editor, 'uniq').checked = !!column.uniq;
      field(editor, 'view_default').checked = view.default !== false;
      field(editor, 'view_priority').value = view.priority == null ? 50 : view.priority;
      editors.appendChild(editor);
    }

    function rowValue(editor) {
      return {
        name: field(editor, 'name').value,
        label: field(editor, 'label').value,
        type: field(editor, 'type').value,
        priority: field(editor, 'priority').value,
        width: field(editor, 'width').value,
        default_present: field(editor, 'default_present').checked,
        default: field(editor, 'default').value,
        idx: field(editor, 'idx').checked,
        uniq: field(editor, 'uniq').checked,
        view_default: field(editor, 'view_default').checked,
        view_priority: field(editor, 'view_priority').value,
        help: field(editor, 'help').value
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

    socket.on('panther-columns-custom::updated', function () {
      setMessage('Custom column config was updated. Restart Panther services to apply it.', 'text-warning');
    });
    socket.emit('panther-columns-custom::read', {}, function (error, response) {
      if (error) return setMessage(String(error), 'text-danger');
      render(response.columns || []);
    });
    root.querySelector('.add-column').addEventListener('click', function () {
      addColumnRow({ type: 'String', priority: 'C', view: { priority: 50, default: true } });
    });
    editors.addEventListener('click', function (event) {
      if (event.target && event.target.classList.contains('remove-column')) {
        var editor = event.target.closest('.column-editor');
        if (editor) editor.remove();
      }
    });
    root.querySelector('.save-columns').addEventListener('click', function () {
      var columns = Array.prototype.slice.call(editors.querySelectorAll('.column-editor')).map(rowValue);
      setMessage('Saving...', 'text-info');
      socket.emit('panther-columns-custom::save', { columns: columns }, function (error, response) {
        if (error) return setMessage(String(error), 'text-danger');
        render(response.columns || []);
        setMessage('Saved. Restart the event server and console to apply these columns.', 'text-success');
      });
    });
  });
})();
