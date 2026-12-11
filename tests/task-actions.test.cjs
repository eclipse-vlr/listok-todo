'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
function runMenuTests(test,assert,source,html,css){
  const a=source.indexOf("function closeTaskActions("),b=source.indexOf("document.addEventListener('click', closeOtherTaskActions)",a);
  if(a<0||b<0)throw Error("Missing menu functions");
  function harness(){
    const doc={activeElement:null};
    const menus=[];
    function makeMenu(){
      const menu={open:true,focusCount:0};
      const toggle={focus(){menu.focusCount++;doc.activeElement=toggle},closest:()=>menu};
      const action={closest:()=>menu};
      menu.contains=x=>x===toggle||x===action;
      menu.querySelector=selector=>{assert.equal(selector,".task-actions-toggle");return toggle};
      menu.toggle=toggle;menu.action=action;menus.push(menu);return menu;
    }
    const list={querySelectorAll:()=>menus.filter(x=>x.open)};
    const api=new Function("document","list",source.slice(a,b)+"return {closeTaskActions,closeOtherTaskActions,handleTaskActionsEscape};")(doc,list);
    return {...api,doc,makeMenu};
  }
  test("outside click closes every open menu",()=>{const h=harness(),a=h.makeMenu(),b=h.makeMenu();h.closeOtherTaskActions({target:{closest:()=>null}});assert.equal(a.open,false);assert.equal(b.open,false)});
  test("click or focus in a menu keeps it open and closes others",()=>{const h=harness(),a=h.makeMenu(),b=h.makeMenu();h.doc.activeElement=b.toggle;h.closeOtherTaskActions({target:b.toggle});assert.equal(a.open,false);assert.equal(b.open,true);assert.equal(b.focusCount,0)});
  test("Escape closes disclosure and returns focus",()=>{const h=harness(),m=h.makeMenu();h.doc.activeElement=m.action;let prevented=false;h.handleTaskActionsEscape({key:"Escape",target:m.action,preventDefault(){prevented=true}});assert.equal(m.open,false);assert.equal(prevented,true);assert.equal(h.doc.activeElement,m.toggle)});
  test("other keys do not close menu",()=>{const h=harness(),m=h.makeMenu();h.handleTaskActionsEscape({key:"Tab",target:m.toggle,preventDefault(){throw Error("unexpected preventDefault")}});assert.equal(m.open,true)});
  test("focus inside a closed menu returns to toggle",()=>{const h=harness(),m=h.makeMenu();h.doc.activeElement=m.action;h.closeTaskActions(m);assert.equal(m.open,false);assert.equal(h.doc.activeElement,m.toggle)});
  test("closing a closed or absent menu is harmless",()=>{const h=harness(),m=h.makeMenu();m.open=false;h.closeTaskActions(m,true);h.closeTaskActions(null);assert.equal(m.focusCount,0)});
  test("all secondary actions remain within the disclosure",()=>{const fragment=html.split('<details class="task-actions">')[1].split('</details>')[0];for(const control of ['class="edit"','class="pin"','class="delete"','data-reschedule="0"','data-reschedule="1"'])assert.ok(fragment.includes(control));assert.ok(html.includes('class="pin-indicator" hidden'));assert.ok(html.includes('class="due-date" hidden'));assert.ok(html.includes('class="subtasks"'))});
  test("hidden metadata and unavailable reschedule actions stay hidden",()=>{assert.ok(css.includes('.note-details[hidden]'));assert.ok(css.includes('.action-panel .reschedule[hidden] { display: none; }'));assert.ok(css.includes('.task-actions:not([open]) > .action-panel { display: none; }'))});
  test("task actions close before their original handlers run",()=>{for(const name of ["reschedule","pin","edit","button"])assert.ok(source.includes("closeTaskActions("+name+".closest('.task-actions'), true);"));assert.ok(source.includes("row?.querySelector('.task-actions-toggle') || input).focus()"))});
}
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
runMenuTests(test, assert, read('app.js'), read('index.html'), read('style.css'));
