import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const flags=vi.hoisted(()=>({compress:vi.fn()}));
vi.mock('../src/core/platform',async original=>({...await original<typeof import('../src/core/platform')>(),isDesktopShell:true,isWebBuild:false,isMobile:false}));
vi.mock('../src/core/imageCompression',async original=>({...await original<typeof import('../src/core/imageCompression')>(),compressTaskImage:flags.compress}));
import { plusEnabled, setPlusSession } from '../src/core/plus';
import { appStore, flushSave, useApp } from '../src/core/store';
import { defaultData, newTask, type TaskImage } from '../src/core/model';
import { syncStore } from '../src/core/syncCtl';
import { whoAmI } from '../src/core/cloud';
import TaskCard from '../src/components/TaskCard';
import Settings from '../src/views/Settings';

(globalThis as {IS_REACT_ACT_ENVIRONMENT?:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
const bytes=[255,216,255,192,0,17,8,0,1,0,1,3,1,17,0,2,17,0,3,17,0,255,217];
const image:TaskImage&{futureField:string}={id:'old-image',name:'合成.jpg',dataUrl:'data:image/jpeg;base64,'+btoa(String.fromCharCode(...bytes)),width:1,height:1,bytes:bytes.length,futureField:'preserve exactly'};
let root:Root,host:HTMLDivElement;
const owner={email:'owner@example.test',token:'synthetic-owner'};
function grant(identity=owner){setPlusSession(identity);}
function Card(){const task=useApp(s=>s.data.tasks[0]);return createElement(TaskCard,{task});}
function settingsAndCard(){return createElement(Fragment,null,createElement(Settings),createElement(Card));}
async function paste(){
 const event=new Event('paste',{bubbles:true,cancelable:true});const file=new File(['synthetic'],'local.png',{type:'image/png'});
 Object.defineProperty(event,'clipboardData',{value:{files:[file],items:[{kind:'file',type:'image/png',getAsFile:()=>file}],getData:()=>''}});
 await act(async()=>document.querySelector('.task-card .row1 textarea')!.dispatchEvent(event));
}
beforeEach(async()=>{
 await flushSave();localStorage.clear();setPlusSession(null);syncStore.setState({session:null});
 vi.spyOn(navigator,'userAgent','get').mockReturnValue('Mozilla/5.0 (Windows NT 10.0; Win64; x64)');
 vi.stubGlobal('fetch',vi.fn(()=>Promise.reject(new Error('All external requests blocked in synthetic test'))));
 vi.stubGlobal('matchMedia',()=>({matches:false,addEventListener(){},removeEventListener(){}}));
 flags.compress.mockReset().mockResolvedValue({...image,id:'new-image'});
 const data=defaultData();data.settings.mode='light';data.tasks=[newTask({id:'plus-test',title:'合成任务',images:[image],subtasks:[{id:'child',title:'合成步骤',done:false,due:null,dueTime:null,priority:null,images:[image]}]})];
 appStore.setState({data,loaded:true,loadError:null,wiped:false});host=document.createElement('div');document.body.append(host);root=createRoot(host);
});
afterEach(async()=>{act(()=>root.unmount());host.remove();setPlusSession(null);await flushSave();vi.restoreAllMocks();vi.unstubAllGlobals();});

describe('图片功能对所有账号开放（2026-12-04）',()=>{
 it('没登录和普通账号都能看到图片，设置里没有 Plus 开关和 Plus 字样',async()=>{
  // 合成环境的 Windows 标识是 beforeEach 里才模拟的；真实 App 加载时就已是 Windows
  setPlusSession(null);await act(async()=>root.render(settingsAndCard()));
  expect(document.querySelectorAll('[data-image-summary]')).toHaveLength(2);
  expect(document.querySelector('[aria-label="Plus功能"]')).toBeNull();expect(host.textContent).not.toMatch(/Plus|Ultra/);
  act(()=>grant({email:'ordinary@example.test',token:'synthetic-ordinary'}));
  expect(document.querySelectorAll('[data-image-summary]')).toHaveLength(2);expect(plusEnabled()).toBe(true);
 });
 it('压缩进行中换了账号，这次操作作废，不会把图片写进账本',async()=>{
  let finish!:(image:TaskImage)=>void;flags.compress.mockImplementation(()=>new Promise<TaskImage>(resolve=>finish=resolve));
  act(()=>{grant();root.render(createElement(Card))});const before=JSON.stringify(appStore.getState().data.tasks[0].images);await paste();
  act(()=>setPlusSession({email:'other@example.test',token:'synthetic-other'}));await act(async()=>finish({...image,id:'must-not-arrive'}));
  expect(JSON.stringify(appStore.getState().data.tasks[0].images)).toBe(before);expect(document.querySelector('[role="status"]')).toBeNull();
 });
 it('选文件时退出登录，选完的文件不再处理；原有图片一张不少',async()=>{
  act(()=>{grant();root.render(createElement(Card))});const button=document.querySelector<HTMLButtonElement>('.sub-image-add')!;
  const input=document.querySelector<HTMLInputElement>('[data-image-picker]')!;act(()=>button.click());act(()=>setPlusSession(null));
  Object.defineProperty(input,'files',{configurable:true,value:[new File(['synthetic'],'late.png',{type:'image/png'})]});
  await act(async()=>input.dispatchEvent(new Event('change',{bubbles:true})));expect(flags.compress).not.toHaveBeenCalled();
  expect(appStore.getState().data.tasks[0].subtasks[0].images).toEqual([image]);expect(document.querySelector('[data-image-summary]')).not.toBeNull();
 });
 it('服务器回执 plus:false 不会藏起图片',async()=>{
  act(()=>{grant();root.render(createElement(Card))});
  vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,status:200,text:async()=>JSON.stringify({email:owner.email,plus:false})} as Response)));
  await act(async()=>{await whoAmI(owner.token)});expect(plusEnabled()).toBe(true);expect(document.querySelector('[data-image-summary]')).not.toBeNull();
 });
});
