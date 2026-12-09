'use strict';

const storageKey = 'listok-todo.tasks.v1';
const themeKey = 'listok-todo.theme';
const form = document.querySelector('#add-form');
const input = document.querySelector('#title-input');
const list = document.querySelector('#tasks');
const template = document.querySelector('#task-template');
const filters = document.querySelector('.filters');
const error = document.querySelector('#input-error');
const storageError = document.querySelector('#storage-error');
const status = document.querySelector('#status');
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

function readTasks() {
  const raw = localStorage.getItem(storageKey);
  if (raw === null) return [];
  const saved = JSON.parse(raw);
  if (!Array.isArray(saved) || !saved.every(task =>
    task && typeof task.id === 'string' && typeof task.title === 'string' && typeof task.done === 'boolean'
  )) throw new Error('Invalid task list');
  return saved;
}

function render() {
  const focusedRow = document.activeElement?.closest('#tasks li');
  const focusedIndex = [...list.children].indexOf(focusedRow);
  const focusedControl = document.activeElement?.matches('.delete') ? 'button' : 'input';
  const done = tasks.filter(task => task.done).length;
  const counts = { all: tasks.length, active: tasks.length - done, done };
  const fraction = tasks.length ? done / tasks.length : 0;
  document.querySelector('.dial').style.setProperty('--sweep', `${fraction}turn`);
  document.querySelector('#progress-text').textContent = `Выполнено ${done} из ${tasks.length}`;
  const progress = document.querySelector('#progress');
  progress.max = tasks.length || 1;
  progress.value = done;

  for (const button of filters.querySelectorAll('button')) {
    const type = button.dataset.filter;
    button.setAttribute('aria-pressed', String(type === filter));
    button.querySelector('span').textContent = counts[type];
  }
  const rows = document.createDocumentFragment();
  for (const task of tasks) {
    if (filter !== 'all' && task.done !== (filter === 'done')) continue;
    const row = template.content.firstElementChild.cloneNode(true);
    row.dataset.id = task.id;
    row.classList.add(paperColors[paperIndex(task)]);
    row.querySelector('input').checked = task.done;
    row.querySelector('.task-label span').textContent = task.title;
    const remove = row.querySelector('button');
    remove.setAttribute('aria-label', `Удалить задачу «${task.title}»`);
    remove.title = 'Удалить задачу';
    rows.append(row);
  }
  list.replaceChildren(rows);
  document.querySelector('#empty').hidden = list.childElementCount > 0;
  const emptyTitles = { all: 'Пока нет задач', active: 'Нет активных задач', done: 'Нет готовых задач' };
  document.querySelector('#empty-title').textContent = emptyTitles[filter];
  document.querySelector('#empty-hint').textContent = filter === 'done'
    ? 'Здесь появятся задачи, которые вы отметили галочкой.'
    : 'Запишите новую задачу в поле выше.';
  if (focusedRow) {
    const row = [...list.children].find(item => item.dataset.id === focusedRow.dataset.id)
      || list.children[Math.min(focusedIndex, list.childElementCount - 1)];
    (row?.querySelector(focusedControl) || input).focus();
  }
}

function reloadTasks() {
  try {
    tasks = readTasks();
    storageError.textContent = '';
  } catch {
    storageError.textContent = 'Не удалось прочитать список. Проверьте доступ к хранилищу браузера.';
  }
  render();
}

async function changeTasks(update, message) {
  function save() {
    const next = update(readTasks());
    localStorage.setItem(storageKey, JSON.stringify(next));
    tasks = next;
  }
  try {
    if (navigator.locks) await navigator.locks.request(storageKey, save);
    else save();
  } catch {
    storageError.textContent = 'Не удалось сохранить изменение. Проверьте доступ к хранилищу браузера и попробуйте ещё раз.';
    render();
    return false;
  }
  storageError.textContent = '';
  status.textContent = message;
  render();
  return true;
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (submitting) return;
  const draft = input.value;
  const title = draft.trim();
  if (!title) {
    input.setAttribute('aria-invalid', 'true');
    error.textContent = 'Введите название задачи.';
    input.focus();
    return;
  }
  submitting = true;
  const saved = await changeTasks(current => {
    const nextColor = current.length ? (paperIndex(current[0]) + 1) % paperColors.length : 0;
    return [{ id: crypto.randomUUID(), title, done: false, paper: paperColors[nextColor] }, ...current];
  }, 'Задача добавлена.');
  submitting = false;
  if (!saved) return;
  if (filter === 'done') {
    filter = 'all';
    render();
  }
  if (input.value === draft) input.value = '';
  input.focus();
});

input.addEventListener('input', () => {
  error.textContent = '';
  input.removeAttribute('aria-invalid');
});

list.addEventListener('change', event => {
  const checkbox = event.target;
  if (!checkbox.matches('input[type=checkbox]')) return;
  const id = checkbox.closest('li').dataset.id;
  const done = checkbox.checked;
  changeTasks(current => current.map(task => task.id === id ? { ...task, done } : task),
    done ? 'Задача выполнена.' : 'Задача снова активна.');
});

list.addEventListener('click', event => {
  const button = event.target.closest('.delete');
  if (!button) return;
  const id = button.closest('li').dataset.id;
  changeTasks(current => current.filter(task => task.id !== id), 'Задача удалена.');
});

filters.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  filter = button.dataset.filter;
  render();
});

window.addEventListener('storage', event => {
  if (event.key === storageKey || event.key === null) reloadTasks();
});

const today = new Date();
const dateLabel = document.querySelector('#today');
dateLabel.dateTime = [today.getFullYear(), String(today.getMonth() + 1).padStart(2, '0'),
  String(today.getDate()).padStart(2, '0')].join('-');
dateLabel.textContent = today.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });

initTheme();
reloadTasks();
