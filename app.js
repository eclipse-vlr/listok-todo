'use strict';

const storageKey = 'listok-todo.tasks.v1';
const themeKey = 'listok-todo.theme';
const form = document.querySelector('#add-form');
const input = document.querySelector('#title-input');
const newDue = document.querySelector('#new-due');
const hiddenTaskNotice = document.querySelector('#hidden-task-notice');
let latestTaskId;
const list = document.querySelector('#tasks');
const subtaskTemplate = document.querySelector('#subtask-template');
const openSubtasks = new Set();
const subtaskDrafts = new Map();
const submittingSubtasks = new Set();
const toggleCompleted = document.querySelector('#toggle-completed');
let completedExpanded = true;
const template = document.querySelector('#task-template');
const filters = document.querySelector('.filters');
const search = document.querySelector('#task-search');
const clearSearch = document.querySelector('#clear-search');
const searchToggle = document.querySelector('#search-toggle');
const searchPanel = document.querySelector('#search-panel');
const error = document.querySelector('#input-error');
const storageError = document.querySelector('#storage-error');
const status = document.querySelector('#status');
const undoRegion = document.querySelector('#undo-region');
const undoDuration = 5000;
const editDialog = document.querySelector('#edit-dialog');
const editForm = document.querySelector('#edit-form');
const editInput = document.querySelector('#edit-title');
const editDue = document.querySelector('#edit-due');
const editError = document.querySelector('#edit-error');
let editingId;
let savingEdit = false;
const constellation = document.querySelector('.constellation');
const pendingDeletes = new Map();
const deleting = new Set();
let undoOrder = [];
const themeToggle = document.querySelector('#theme-toggle');
const themeColorMeta = document.querySelector('#theme-color');
let tasks = [];
let filter = 'all';
let submitting = false;
const paperColors = ['amber', 'blue', 'lilac'];

function paperIndex(task) {
  const saved = paperColors.indexOf(task.paper);
  if (saved !== -1) return saved;
  // Older tasks have only an ID, title and completion flag.
  return Array.from(task.id).reduce((sum, char) => sum + char.codePointAt(0), 0) % paperColors.length;
}

function getPreferredTheme() {
  try {
    const saved = localStorage.getItem(themeKey);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {}
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  if (themeColorMeta) {
    themeColorMeta.content = theme === 'light' ? '#eef1f8' : '#101526';
  }
  if (themeToggle) {
    themeToggle.setAttribute('aria-label', theme === 'light' ? 'Включить тёмную тему' : 'Включить светлую тему');
  }
}

function initTheme() {
  const theme = getPreferredTheme();
  applyTheme(theme);

  if (themeToggle) {
    themeToggle.addEventListener('click', () => {
      const next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
      applyTheme(next);
      try {
        localStorage.setItem(themeKey, next);
      } catch {}
    });
  }

  // React to system preference changes only when user hasn't chosen manually
  window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', (e) => {
    try {
      if (localStorage.getItem(themeKey) === null) {
        applyTheme(e.matches ? 'light' : 'dark');
      }
    } catch {}
  });
}

function validTaskItem(item) {
  return item && typeof item === 'object' && !Array.isArray(item)
    && typeof item.id === 'string' && item.id.trim() !== ''
    && typeof item.title === 'string' && typeof item.done === 'boolean';
}

function validateTasks(saved) {
  if (!Array.isArray(saved)) throw new Error('Invalid task list');
  const ids = new Set();
  for (const task of saved) {
    if (!validTaskItem(task) || ids.has(task.id)) throw new Error('Invalid task');
    ids.add(task.id);
    // Older tasks need only id, title and done. Unknown fields are preserved.
    if (task.due !== undefined && task.due !== '' && !validDue(task.due)) {
      throw new Error('Invalid due date');
    }
    if (task.pinned !== undefined && typeof task.pinned !== 'boolean') {
      throw new Error('Invalid pinned flag');
    }
    if (task.subtasks !== undefined) {
      if (!Array.isArray(task.subtasks)) throw new Error('Invalid subtask list');
      const stepIds = new Set();
      for (const step of task.subtasks) {
        if (!validTaskItem(step) || stepIds.has(step.id)) throw new Error('Invalid subtask');
        stepIds.add(step.id);
      }
    }
  }
  return saved;
}

function readTasks() {
  const raw = localStorage.getItem(storageKey);
  return raw === null ? [] : validateTasks(JSON.parse(raw));
}

function localDate(date = new Date()) {
  return [String(date.getFullYear()).padStart(4, '0'), String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0')].join('-');
}

function validDue(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const [year, month, day] = date.split('-').map(Number);
  if (!year || month < 1 || month > 12 || day < 1) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= days[month - 1];
}

function showSubtasks(count, open, draft) {
  return count > 0 || open || draft.length > 0;
}

function renderSubtasks(row, task) {
  const details = row.querySelector('.subtasks');
  const steps = task.subtasks || [];
  const draft = subtaskDrafts.get(task.id) || '';
  details.open = openSubtasks.has(task.id);
  details.hidden = !showSubtasks(steps.length, details.open, draft);
  details.querySelector('.subtask-form input').value = draft;
  details.querySelector('.subtask-form button').disabled = submittingSubtasks.has(task.id);
  if (!steps.length) {
    details.querySelector('summary').addEventListener('click', event => {
      if (details.open) return;
      event.preventDefault();
      openSubtasks.add(task.id);
      details.open = true;
      details.classList.add('subtasks-reveal');
      details.querySelector('.subtask-form input').focus();
    });
  }
  details.addEventListener('toggle', () => {
    if (!details.isConnected) return;
    if (details.open && !openSubtasks.has(task.id)) {
      openSubtasks.add(task.id);
      details.classList.add('subtasks-reveal');
    } else if (!details.open) {
      openSubtasks.delete(task.id);
      details.classList.remove('subtasks-reveal');
      if (!showSubtasks(steps.length, false, subtaskDrafts.get(task.id) || '')) {
        const hadFocus = details.contains(document.activeElement);
        details.hidden = true;
        if (hadFocus) row.querySelector('.task-actions-toggle').focus();
      }
    }
  });
  details.querySelector('summary span').textContent = steps.length
    ? `Подзадачи ${steps.filter(step => step.done).length}/${steps.length}` : 'Добавить шаг';
  const stepsList = details.querySelector('.subtask-list');
  for (const step of steps) {
    const item = subtaskTemplate.content.firstElementChild.cloneNode(true);
    item.dataset.step = step.id;
    item.querySelector('input').checked = step.done;
    item.querySelector('span').textContent = step.title;
    item.querySelector('button').setAttribute('aria-label', `Удалить подзадачу «${step.title}»`);
    stepsList.append(item);
  }
}

function render() {
  const focusedRow = document.activeElement?.closest('#tasks > .note');
  const focusedIndex = [...list.children].indexOf(focusedRow);
  const focusedStep = document.activeElement?.closest('[data-step]');
  const focusedControl = document.activeElement?.closest('.task-actions')
    ? '.task-actions-toggle'
    : ['.subtasks > summary', '.subtask-form input', '.subtask-form button', '.remove-subtask'].find(selector =>
      document.activeElement?.matches(selector)) || 'input';
  const done = tasks.filter(task => task.done).length;
  if (!done || done !== tasks.length) constellation.classList.remove('celebrating');
  const todayKey = localDate();
  const isDueToday = task => !task.done && validDue(task.due) && task.due <= todayKey;
  const counts = { all: tasks.length, active: tasks.length - done, today: tasks.filter(isDueToday).length, done };
  const fraction = tasks.length ? done / tasks.length : 0;
  document.querySelector('.dial').style.setProperty('--sweep', `${fraction}turn`);
  document.querySelector('#progress-text').textContent = `Выполнено ${done} из ${tasks.length}`;
  const progress = document.querySelector('#progress');
  progress.max = tasks.length || 1;
  progress.value = done;

  for (const button of filters.querySelectorAll('button')) {
    const type = button.dataset.filter;
    button.setAttribute('aria-pressed', String(type === filter));
    const label = type === 'today' ? 'Сегодня и просроченные' : button.textContent.trim();
    button.setAttribute('aria-label', label + ': ' + counts[type]);
    button.title = label + ': ' + counts[type];
  }
  const rows = document.createDocumentFragment();
  const query = search.value.trim().toLocaleLowerCase('ru');
  const canCollapse = filter === 'all' && !query && done > 0;
  toggleCompleted.hidden = !canCollapse;
  toggleCompleted.setAttribute('aria-expanded', String(completedExpanded));
  toggleCompleted.querySelector('.completed-count').textContent = String(done);
  const ordered = [...tasks].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));
  clearSearch.hidden = !search.value;
  for (const task of ordered) {
    if (filter === 'today' ? !isDueToday(task)
      : filter !== 'all' && task.done !== (filter === 'done')) continue;
    if (canCollapse && !completedExpanded && task.done) continue;
    if (query && !task.title.toLocaleLowerCase('ru').includes(query)) continue;
    const row = template.content.firstElementChild.cloneNode(true);
    row.dataset.id = task.id;
    row.classList.add(paperColors[paperIndex(task)]);
    row.querySelector('input').checked = task.done;
    row.querySelector('.task-label span').textContent = task.title;
    const actions = row.querySelector('.task-actions-toggle');
    actions.setAttribute('aria-label', `Действия с задачей «${task.title}»`);
    const edit = row.querySelector('.edit');
    edit.setAttribute('aria-label', `Изменить задачу «${task.title}»`);
    edit.title = 'Изменить задачу';
    const remove = row.querySelector('.delete');
    remove.setAttribute('aria-label', `Удалить задачу «${task.title}»`);
    remove.title = 'Удалить задачу';
    const pin = row.querySelector('.pin');
    pin.setAttribute('aria-label', `Закрепление задачи «${task.title}»`);
    pin.setAttribute('aria-pressed', String(Boolean(task.pinned)));
    pin.title = task.pinned ? 'Открепить задачу' : 'Закрепить задачу';
    pin.textContent = task.pinned ? 'Открепить' : 'Закрепить';
    row.querySelector('.pin-indicator').hidden = !task.pinned;
    row.querySelector('.note-details').hidden = !task.pinned && (task.done || !validDue(task.due));
    const due = row.querySelector('.due-date');
    if (!task.done && validDue(task.due)) {
      due.hidden = false;
      due.dateTime = task.due;
      due.classList.toggle('overdue', task.due < todayKey);
      due.textContent = task.due < todayKey ? 'Просрочено'
        : task.due === todayKey ? 'Сегодня' : task.due.slice(5).split('-').reverse().join('.');
      due.title = task.due.split('-').reverse().join('.');
      row.querySelector('.reschedule').hidden = task.due >= todayKey;
    }
    renderSubtasks(row, task);
    rows.append(row);
  }
  list.replaceChildren(rows);
  hiddenTaskNotice.hidden = !latestTaskId
    || !tasks.some(task => task.id === latestTaskId)
    || [...list.children].some(row => row.dataset.id === latestTaskId);
  if (hiddenTaskNotice.hidden) latestTaskId = undefined;
  document.querySelector('#empty').hidden = list.childElementCount > 0 || canCollapse;
  const emptyTitles = { all: 'Пока нет задач', active: 'Нет активных задач', today: 'На сегодня задач нет', done: 'Нет готовых задач' };
  document.querySelector('#empty-title').textContent = query ? 'Ничего не найдено' : emptyTitles[filter];
  document.querySelector('#empty-hint').textContent = query ? 'Измените запрос или выберите другой фильтр.'
    : filter === 'today' ? 'Здесь появятся задачи на сегодня и просроченные.' : filter === 'done'
    ? 'Здесь появятся задачи, которые вы отметили галочкой.'
    : 'Запишите новую задачу в поле выше.';
  if (focusedRow) {
    const row = [...list.children].find(item => item.dataset.id === focusedRow.dataset.id)
      || list.children[Math.min(focusedIndex, list.childElementCount - 1)];
    const step = focusedStep && [...(row?.querySelectorAll('[data-step]') || [])]
      .find(item => item.dataset.step === focusedStep.dataset.step);
    const control = focusedStep ? step?.querySelector(focusedControl) || row?.querySelector('.subtasks > summary')
      : row?.querySelector(focusedControl);
    (control?.closest('[hidden]') ? row?.querySelector('.task-actions-toggle') || input : control || input)?.focus();
  }
}

function reloadTasks() {
  try {
    tasks = readTasks();
    storageError.textContent = '';
  } catch {
    storageError.textContent = 'Не удалось прочитать список: данные повреждены или хранилище недоступно. Исходные данные не изменены.';
  }
  render();
}

async function changeTasks(update, message, afterSave) {
  function save() {
    const current = readTasks();
    const next = update(current);
    if (next !== current) localStorage.setItem(storageKey, JSON.stringify(validateTasks(next)));
    tasks = next;
    if (afterSave) afterSave();
  }
  try {
    if (navigator.locks) await navigator.locks.request(storageKey, save);
    else save();
  } catch {
    storageError.textContent = 'Не удалось сохранить изменение. Проверьте доступ к хранилищу браузера и состояние данных.';
    render();
    return false;
  }
  storageError.textContent = '';
  status.textContent = typeof message === 'function' ? message() : message;
  render();
  return true;
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (submitting) return;
  const draft = input.value;
  const due = newDue.value;
  const title = draft.trim();
  if (!title) {
    input.setAttribute('aria-invalid', 'true');
    error.textContent = 'Введите название задачи.';
    input.focus();
    return;
  }
  if (newDue.validity.badInput || (due && !validDue(due))) {
    error.textContent = 'Укажите корректную дату срока.';
    newDue.closest('details').open = true;
    newDue.focus();
    return;
  }
  submitting = true;
  const id = crypto.randomUUID();
  const saved = await changeTasks(current => {
    const nextColor = current.length ? (paperIndex(current[0]) + 1) % paperColors.length : 0;
    return [{ id, title, done: false, due, paper: paperColors[nextColor] }, ...current];
  }, 'Задача добавлена.', () => { latestTaskId = id; });
  submitting = false;
  if (!saved) return;
  if (input.value === draft) input.value = '';
  if (newDue.value === due) {
    newDue.value = '';
    newDue.closest('details').open = false;
  }
  input.focus();
});

hiddenTaskNotice.querySelector('button').addEventListener('click', () => {
  const id = latestTaskId;
  captureTaskPositions();
  filter = 'all';
  search.value = '';
  completedExpanded = true;
  render();
  animateTaskPositions();
  const row = [...list.children].find(item => item.dataset.id === id);
  (row?.querySelector('.task-label input') || input).focus();
});

input.addEventListener('input', () => {
  error.textContent = '';
  input.removeAttribute('aria-invalid');
});

list.addEventListener('change', event => {
  const checkbox = event.target;
  if (!checkbox.matches('input[type=checkbox]')) return;
  const step = checkbox.closest('[data-step]');
  if (step) {
    const checked = checkbox.checked;
    updateSubtasks(step, steps => steps.map(item => item.id === step.dataset.step ? { ...item, done: checked } : item),
      checked ? 'Подзадача выполнена.' : 'Подзадача снова активна.');
    return;
  }
  const id = checkbox.closest('li').dataset.id;
  const done = checkbox.checked;
  let completedList = false;
  changeTasks(current => {
    const changed = current.find(task => task.id === id);
    if (!changed || changed.done === done) return current;
    const next = current.map(task => task.id === id ? { ...task, done } : task);
    completedList = done && next.every(task => task.done);
    return next;
  }, done ? 'Задача выполнена.' : 'Задача снова активна.', () => {
    if (!done) constellation.classList.remove('celebrating');
    if (completedList && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      constellation.classList.add('celebrating');
    }
  });
});

constellation.addEventListener('animationend', event => {
  if (event.target === constellation) constellation.classList.remove('celebrating');
});
matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', event => {
  if (event.matches) constellation.classList.remove('celebrating');
});

function mergeUndoOrder(order, current, pendingIds) {
  const liveIds = current.map(task => task.id);
  const known = new Set(order);
  const keep = new Set([...liveIds, ...pendingIds]);
  return [...liveIds.filter(id => !known.has(id)), ...order.filter(id => keep.has(id))];
}

function restoreDeletedTask(current, task, order) {
  if (current.some(item => item.id === task.id)) return current;
  const position = order.indexOf(task.id);
  const following = new Set(position < 0 ? [] : order.slice(position + 1));
  const index = current.findIndex(item => following.has(item.id));
  const next = [...current];
  next.splice(index < 0 ? next.length : index, 0, task);
  return next;
}

function animateRemoved(id) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const row = [...list.children].find(item => item.dataset.id === id);
  if (!row || typeof row.animate !== 'function') return;
  const rect = row.getBoundingClientRect();
  const style = getComputedStyle(row);
  const ghost = row.cloneNode(true);
  ghost.classList.add('falling-note');
  ghost.setAttribute('aria-hidden', 'true');
  ghost.setAttribute('inert', '');
  for (const control of ghost.querySelectorAll('button, input')) control.disabled = true;
  Object.assign(ghost.style, {
    left: rect.left + 'px',
    top: rect.top + 'px',
    width: rect.width + 'px',
    height: rect.height + 'px',
    padding: style.padding,
    minHeight: '0',
  });
  document.body.append(ghost);
  try {
    const motion = ghost.animate([
      { transform: 'translate(0, 0) rotate(0deg)', opacity: 1 },
      { transform: 'translate(4px, -7px) rotate(2deg)', opacity: 1, offset: 0.18 },
      { transform: 'translate(16px, 85px) rotate(11deg)', opacity: 0 },
    ], { duration: 420, easing: 'cubic-bezier(.3,.15,.65,1)', fill: 'forwards' });
    motion.finished.then(() => ghost.remove(), () => ghost.remove());
    setTimeout(() => ghost.remove(), 600);
  } catch {
    ghost.remove();
  }
}

function dismissUndo(id) {
  const entry = pendingDeletes.get(id);
  if (!entry) return;
  clearTimeout(entry.timer);
  const focused = entry.element.contains(document.activeElement);
  entry.element.remove();
  pendingDeletes.delete(id);
  if (!pendingDeletes.size) undoOrder = [];
  if (focused) (undoRegion.querySelector('button:not(:disabled)') || input).focus();
}

async function undoDelete(id) {
  const entry = pendingDeletes.get(id);
  if (!entry || entry.busy) return;
  if (Date.now() >= entry.deadline) {
    dismissUndo(id);
    return;
  }
  entry.busy = true;
  entry.button.disabled = true;
  let expired = false;
  const saved = await changeTasks(current => {
    expired = Date.now() >= entry.deadline;
    return expired ? current : restoreDeletedTask(current, entry.task, undoOrder);
  }, () => expired ? 'Время отмены истекло.' : 'Задача восстановлена.');
  if (saved || Date.now() >= entry.deadline) {
    dismissUndo(id);
  } else {
    entry.busy = false;
    entry.button.disabled = false;
    entry.button.focus();
  }
}

function offerUndo(task) {
  const element = document.createElement('div');
  element.className = 'undo-toast';
  element.style.setProperty('--undo-duration', `${undoDuration}ms`);
  const label = document.createElement('span');
  label.className = 'undo-title';
  label.textContent = 'Удалена: «' + task.title + '»';
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Отменить';
  button.setAttribute('aria-label', 'Отменить удаление задачи «' + task.title + '»');
  element.append(label, button);
  const entry = { task, element, button, deadline: Date.now() + undoDuration, busy: false };
  pendingDeletes.set(task.id, entry);
  button.addEventListener('click', () => undoDelete(task.id));
  undoRegion.prepend(element);
  entry.timer = setTimeout(() => {
    if (!entry.busy) dismissUndo(task.id);
  }, undoDuration);
}

function closeTaskActions(menu, restoreFocus = false) {
  if (!menu?.open) return;
  const hadFocus = menu.contains(document.activeElement);
  menu.open = false;
  if (restoreFocus || hadFocus) menu.querySelector('.task-actions-toggle').focus();
}

function closeOtherTaskActions(event) {
  const activeMenu = event.target.closest('.task-actions');
  for (const menu of list.querySelectorAll('.task-actions[open]')) {
    if (menu !== activeMenu) closeTaskActions(menu);
  }
}

function handleTaskActionsEscape(event) {
  if (event.key !== 'Escape') return;
  const menu = event.target.closest('.task-actions[open]');
  if (!menu) return;
  event.preventDefault();
  closeTaskActions(menu, true);
}

document.addEventListener('click', closeOtherTaskActions);
document.addEventListener('focusin', closeOtherTaskActions);
list.addEventListener('keydown', handleTaskActionsEscape);

list.addEventListener('click', async event => {
  const addStep = event.target.closest('.add-step');
  if (addStep) {
    const row = addStep.closest('.note');
    closeTaskActions(addStep.closest('.task-actions'), true);
    const details = row.querySelector('.subtasks');
    openSubtasks.add(row.dataset.id);
    details.hidden = false;
    details.open = true;
    details.classList.add('subtasks-reveal');
    details.querySelector('.subtask-form input').focus();
    return;
  }
  const reschedule = event.target.closest('[data-reschedule]');
  if (reschedule) {
    const id = reschedule.closest('.note').dataset.id;
    closeTaskActions(reschedule.closest('.task-actions'), true);
    const date = new Date();
    date.setDate(date.getDate() + Number(reschedule.dataset.reschedule));
    const saved = await changeTasks(current => current.map(task => task.id === id ? { ...task, due: localDate(date) } : task),
      'Срок перенесён.', captureTaskPositions);
    animateTaskPositions();
    if (saved) revealDue(id);
    return;
  }
  const removeStep = event.target.closest('.remove-subtask');
  if (removeStep) {
    const id = removeStep.closest('[data-step]').dataset.step;
    updateSubtasks(removeStep, steps => steps.filter(step => step.id !== id), 'Подзадача удалена.');
    return;
  }
  const pin = event.target.closest('.pin');
  if (pin) {
    const id = pin.closest('li').dataset.id;
    const pinned = pin.getAttribute('aria-pressed') !== 'true';
    closeTaskActions(pin.closest('.task-actions'), true);
    await changeTasks(current => current.map(task => task.id === id ? { ...task, pinned } : task),
      pinned ? 'Задача закреплена.' : 'Задача откреплена.', captureTaskPositions);
    animateTaskPositions();
    return;
  }
  const edit = event.target.closest('.edit');
  if (edit) {
    const task = tasks.find(item => item.id === edit.closest('li').dataset.id);
    if (!task) return;
    closeTaskActions(edit.closest('.task-actions'), true);
    editingId = task.id;
    editInput.value = task.title;
    editDue.value = task.due || '';
    editError.textContent = '';
    editInput.removeAttribute('aria-invalid');
    editDialog.showModal();
    editInput.select();
    return;
  }
  const button = event.target.closest('.delete');
  if (!button) return;
  const id = button.closest('li').dataset.id;
  if (deleting.has(id)) return;
  closeTaskActions(button.closest('.task-actions'), true);
  deleting.add(id);
  let removed;
  let order;
  try {
    await changeTasks(current => {
      removed = current.find(task => task.id === id);
      if (!removed) return current;
      order = mergeUndoOrder(undoOrder, current, pendingDeletes.keys());
      return current.filter(task => task.id !== id);
    }, () => removed ? 'Задача удалена. Отменить удаление можно в течение пяти секунд.' : 'Задача уже удалена.', () => {
      if (!removed) return;
      undoOrder = order;
      offerUndo(removed);
      animateRemoved(id);
    });
  } finally {
    deleting.delete(id);
  }
});

function updateSubtasks(control, update, message, afterSave) {
  const id = control.closest('.note').dataset.id;
  return changeTasks(current => current.map(task => task.id === id
    ? { ...task, subtasks: update(task.subtasks || []) } : task), message, afterSave);
}

list.addEventListener('input', event => {
  const field = event.target;
  if (!field.matches('.subtask-form input')) return;
  const id = field.closest('.note').dataset.id;
  if (field.value) subtaskDrafts.set(id, field.value);
  else subtaskDrafts.delete(id);
});

list.addEventListener('submit', async event => {
  if (!event.target.matches('.subtask-form')) return;
  event.preventDefault();
  const field = event.target.querySelector('input');
  const id = field.closest('.note').dataset.id;
  if (submittingSubtasks.has(id)) return;
  const draft = field.value;
  const title = draft.trim();
  if (!title) return;
  subtaskDrafts.set(id, draft);
  submittingSubtasks.add(id);
  event.target.querySelector('button').disabled = true;
  let added = false;
  try {
    await updateSubtasks(field, steps => {
      added = true;
      return [...steps, { id: crypto.randomUUID(), title, done: false }];
    }, () => added ? 'Подзадача добавлена.' : 'Задача уже удалена.', () => {
      // Clear only the submitted draft, not text typed while saving.
      if (added && subtaskDrafts.get(id) === draft) subtaskDrafts.delete(id);
    });
  } finally {
    submittingSubtasks.delete(id);
    const row = [...list.children].find(item => item.dataset.id === id);
    const button = row?.querySelector('.subtask-form button');
    if (button) button.disabled = false;
  }
});


function revealDue(id) {
  const row = [...list.children].find(item => item.dataset.id === id);
  row?.querySelector('.due-date:not([hidden])')?.classList.add('due-reveal');
}

editForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (savingEdit) return;
  const title = editInput.value.trim();
  const due = editDue.value;
  if (!title) {
    editError.textContent = 'Введите название задачи.';
    editInput.setAttribute('aria-invalid', 'true');
    editInput.focus();
    return;
  }
  if (editDue.validity.badInput || (due && !validDue(due))) {
    editError.textContent = 'Укажите корректную дату срока.';
    editDue.focus();
    return;
  }
  savingEdit = true;
  let found = false;
  const saved = await changeTasks(current => {
    found = current.some(task => task.id === editingId);
    return found ? current.map(task => task.id === editingId ? { ...task, title, due } : task) : current;
  }, () => found ? 'Задача сохранена.' : 'Задача уже удалена.');
  savingEdit = false;
  if (saved && found) {
    editDialog.close();
    revealDue(editingId);
  }
  else editError.textContent = saved ? 'Задача уже удалена.' : 'Не удалось сохранить название. Попробуйте ещё раз.';
});

editInput.addEventListener('input', () => {
  editError.textContent = '';
  editInput.removeAttribute('aria-invalid');
});
editForm.querySelector('.edit-cancel').addEventListener('click', () => {
  if (!savingEdit) editDialog.close();
});
editDialog.addEventListener('cancel', event => {
  if (savingEdit) event.preventDefault();
});
editDialog.addEventListener('close', () => {
  const row = [...list.children].find(item => item.dataset.id === editingId);
  (row?.querySelector('.task-actions-toggle') || input).focus();
});

filters.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button || button.dataset.filter === filter) return;
  captureTaskPositions();
  filter = button.dataset.filter;
  render();
  animateTaskPositions();
});

function setSearchExpanded(expanded) {
  searchPanel.hidden = !expanded;
  searchToggle.setAttribute('aria-expanded', String(expanded));
  const label = expanded ? 'Закрыть поиск и сбросить запрос' : 'Открыть поиск';
  searchToggle.setAttribute('aria-label', label);
  searchToggle.title = label;
  if (expanded) {
    search.focus();
    return;
  }
  if (search.value) {
    captureTaskPositions();
    search.value = '';
    render();
    animateTaskPositions();
  }
  searchToggle.focus();
}

searchToggle.addEventListener('click', () => setSearchExpanded(searchPanel.hidden));
searchPanel.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  event.preventDefault();
  setSearchExpanded(false);
});

search.addEventListener('input', () => {
  if (!search.value.trim()) captureTaskPositions();
  render();
  animateTaskPositions();
});
clearSearch.addEventListener('click', () => {
  captureTaskPositions();
  search.value = '';
  render();
  animateTaskPositions();
  search.focus();
});

let previousPositions;
toggleCompleted.addEventListener('click', () => {
  captureTaskPositions();
  completedExpanded = !completedExpanded;
  render();
  animateTaskPositions();
});

function captureTaskPositions() {
  const animate = typeof Element.prototype.animate === 'function'
    && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  previousPositions = null;
  if (animate) {
    previousPositions = new Map();
    for (const row of list.children) {
      previousPositions.set(row.dataset.id, {
        bounds: row.getBoundingClientRect(),
        opacity: getComputedStyle(row).opacity,
      });
    }
  }
}

function animateTaskPositions() {
  const previous = previousPositions;
  previousPositions = null;
  if (!previous) return;
  for (const row of list.children) {
    const start = previous.get(row.dataset.id);
    if (!start) {
      row.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' });
      continue;
    }
    const end = row.getBoundingClientRect();
    const x = start.bounds.left - end.left;
    const y = start.bounds.top - end.top;
    if (!x && !y && start.opacity === '1') continue;
    row.animate([
      { transform: `translate(${x}px, ${y}px)`, opacity: start.opacity },
      { transform: 'none', opacity: 1 },
    ], { duration: 220, easing: 'ease-out' });
  }
}

window.addEventListener('storage', event => {
  if (event.key === storageKey || event.key === null) reloadTasks();
});

const dateLabel = document.querySelector('#today');

function refreshDate(now = new Date()) {
  const date = localDate(now);
  if (dateLabel.dateTime === date) return false;
  dateLabel.dateTime = date;
  dateLabel.textContent = now.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });
  return true;
}

function refreshBoardDate() {
  if (refreshDate()) render();
}

// Timers may be throttled while the tab is hidden. Refresh immediately on return.
setInterval(refreshBoardDate, 30000);
window.addEventListener('focus', refreshBoardDate);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refreshBoardDate();
});

refreshDate();
initTheme();
reloadTasks();
