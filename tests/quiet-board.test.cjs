'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
function runQuietTests(test,assert,source,html,css){
  const searchStart=source.indexOf("function setSearchExpanded("),searchEnd=source.indexOf("searchToggle.addEventListener('click'",searchStart);
  const a=source.indexOf("function showSubtasks("),b=source.indexOf("function renderSubtasks(",a);
  if(searchStart<0||searchEnd<0||a<0||b<0)throw Error("Missing test target");
  const show=new Function(source.slice(a,b)+"return showSubtasks;")();
  function harness(value=""){
    const state={renders:0,captures:0,animations:0,focus:""};
    const panel={hidden:true},toggle={setAttribute(k,v){this[k]=v},focus(){state.focus="toggle"}},search={value,focus(){state.focus="search"}};
    const expand=new Function("searchPanel","searchToggle","search","captureTaskPositions","render","animateTaskPositions",source.slice(searchStart,searchEnd)+"return setSearchExpanded;")(panel,toggle,search,()=>state.captures++,()=>state.renders++,()=>state.animations++);
    return {state,panel,toggle,search,expand};
  }
  test("search opens and focuses the field",()=>{const h=harness();h.expand(true);assert.equal(h.panel.hidden,false);assert.equal(h.toggle["aria-expanded"],"true");assert.equal(h.state.focus,"search")});
  test("closing a nonempty search clears the query and renders",()=>{const h=harness("test");h.expand(false);assert.equal(h.search.value,"");assert.equal(h.panel.hidden,true);assert.equal(h.state.renders,1);assert.equal(h.state.animations,1);assert.equal(h.state.focus,"toggle");assert.equal(h.toggle["aria-expanded"],"false")});
  test("closing empty search does not rerender",()=>{const h=harness();h.expand(false);assert.equal(h.state.renders,0)});
  test("empty closed subtasks are hidden",()=>assert.equal(show(0,false,""),false));
  test("existing steps, open editor and unfinished draft stay visible",()=>{assert.equal(show(1,false,""),true);assert.equal(show(0,true,""),true);assert.equal(show(0,false,"draft"),true)});
  test("today retains overdue semantics and counts remain accessible",()=>{assert.ok(html.includes('aria-label="Сегодня и просроченные"'));assert.ok(source.includes("task.due <= todayKey"));assert.ok(source.includes("label + ': ' + counts[type]"))});
  test("add step stays reachable via menu",()=>{assert.ok(html.split('<details class="task-actions">')[1].split('</details>')[0].includes('class="add-step"'));assert.ok(source.includes("openSubtasks.add(row.dataset.id)"));assert.ok(source.includes("details.hidden = false;"))});
  test("hidden panels explicitly hidden by styles",()=>assert.ok(css.includes("#search-panel[hidden], .subtasks[hidden] { display: none; }")));
}
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
runQuietTests(test, assert, read('app.js'), read('index.html'), read('style.css'));
