'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
function runTests(test,assert,source){
  function section(start,end){const a=source.indexOf(start),b=source.indexOf(end,a);if(a<0||b<0)throw Error("Missing test target");return source.slice(a,b)}
  const code=section("function validTaskItem(","function renderSubtasks(")+section("async function changeTasks(","form.addEventListener('submit',")+section("function refreshDate(","// Timers may be throttled");
  function setup(raw){let writes=0,renders=0;const localStorage={getItem:()=>raw,setItem:()=>{writes++}},dateLabel={dateTime:"",textContent:""},storageError={textContent:""},status={textContent:""};
    const f=new Function("localStorage","dateLabel","render","navigator","storageError","status","const storageKey='test'; let tasks=[];"+code+"return {readTasks,validDue,refreshDate,refreshBoardDate,changeTasks};");
    return {...f(localStorage,dateLabel,()=>{renders++},{},storageError,status),dateLabel,storageError,writes:()=>writes,renders:()=>renders};
  }
  const task={id:"a",title:"Задача",done:false},step={id:"s",title:"Шаг",done:true};
  test("empty storage",()=>assert.deepEqual(setup(null).readTasks(),[]));
  test("legacy data and unknown fields",()=>{const data=[{...task,extra:{x:1}}];assert.deepEqual(setup(JSON.stringify(data)).readTasks(),data)});
  test("current data",()=>{const data=[{...task,pinned:true,due:"2028-02-29",subtasks:[step]}];assert.deepEqual(setup(JSON.stringify(data)).readTasks(),data)});
  for(const [name,raw] of [["invalid JSON","{"],["invalid root","{}"],["duplicate tasks",JSON.stringify([task,task])],["empty ID",JSON.stringify([{...task,id:""}])],["invalid completion",JSON.stringify([{...task,done:1}])],["invalid subtasks",JSON.stringify([{...task,subtasks:{}}])],["null subtask",JSON.stringify([{...task,subtasks:[null]}])],["duplicate subtasks",JSON.stringify([{...task,subtasks:[step,step]}])],["invalid subtask flag",JSON.stringify([{...task,subtasks:[{...step,done:"true"}]}])],["invalid due",JSON.stringify([{...task,due:"2026-02-30"}])],["invalid pin",JSON.stringify([{...task,pinned:"false"}])]])test(name,()=>{const h=setup(raw);assert.throws(()=>h.readTasks());assert.equal(h.writes(),0)});
  test("corrupt storage blocks write",async()=>{const h=setup("{");assert.equal(await h.changeTasks(()=>[task],"saved"),false);assert.equal(h.writes(),0);assert.ok(h.storageError.textContent)});
  test("invalid update blocks write",async()=>{const h=setup(JSON.stringify([task]));assert.equal(await h.changeTasks(()=>[task,task],"saved"),false);assert.equal(h.writes(),0)});
  test("valid update saves",async()=>{const h=setup(JSON.stringify([task]));assert.equal(await h.changeTasks(()=>[{...task,done:true}],"saved"),true);assert.equal(h.writes(),1)});
  test("calendar validity",()=>{const h=setup(null);for(const d of ["2024-02-29","2000-02-29","2026-12-31","0001-01-01"])assert.equal(h.validDue(d),true);for(const d of ["1900-02-29","2026-02-29","2026-04-31","2026-13-01","2026-00-01","2026-01-00","0000-01-01",null])assert.equal(h.validDue(d),false)});
  test("midnight and new year",()=>{const h=setup(null);assert.equal(h.refreshDate(new Date(2026,11,31,23,59)),true);assert.equal(h.dateLabel.dateTime,"2026-12-31");assert.equal(h.refreshDate(new Date(2026,11,31,23,59,59)),false);assert.equal(h.refreshDate(new Date(2027,0,1)),true);assert.equal(h.dateLabel.dateTime,"2027-01-01")});
  test("rerender only on date change",()=>{const h=setup(null);h.refreshDate(new Date(2000,0,1));h.refreshBoardDate();assert.equal(h.renders(),1);h.refreshBoardDate();assert.equal(h.renders(),1)});
}
runTests(test, assert, fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8'));
