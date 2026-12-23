import { t as T } from '../lib/i18n.js';
const BASE = import.meta.env.BASE_URL;
/**
 * NetCheck — network speed monitoring app.
 *
 * This module owns three things:
 *  1. the monitoring scheduler and Cloudflare/local transfer measurements,
 *  2. the persisted session history and its rendered UI,
 *  3. the shared shell (language menu, share button, contact dialog, PWA).
 * Translation is delegated to i18n.js through the small T() helper below.
 */
'use strict';
/**
 * Translate a UI key, interpolating {placeholders} when values are supplied.
 * @param {string} key Dictionary key.
 * @param {Object<string, *>} [vars] Placeholder values.
 * @returns {string} Translated string, or the key when i18n.js has not loaded.
 */
/**
 * Shorthand for getElementById.
 * @param {string} id Element id.
 * @returns {HTMLElement|null} The element, if present.
 */
const $ = id => document.getElementById(id);
/**
 * localStorage keys. The legacy `pulse.*` names are kept so existing saved
 * sessions continue to load after the rebrand.
 * @constant {string}
 */
const DATA_KEY = 'pulse.tests.v1', SETTINGS_KEY = 'pulse.settings.v1';
/**
 * Cloudflare's speed-test API. Downloads come from the local `.bin` files so
 * the download half of a test does not depend on an external host.
 * @constant {string}
 */
const ENDPOINT = 'https://speed.cloudflare.com';
/**
 * Payload sizes in bytes for each transfer profile.
 * @constant {Object<string, {down: number, up: number}>}
 */
const SIZES = {light:{down:3000000,up:1000000},standard:{down:12000000,up:2000000},large:{down:30000000,up:5000000}};
/**
 * Settings used on a fresh install.
 * @constant {{name: string, interval: number, duration: number, size: string, timeout: number}}
 */
const DEFAULTS = {name:'',interval:60,duration:1800,size:'standard',timeout:20};
/**
 * Machine-readable statuses mapped to translated labels. The keys are also
 * used to validate restored data, so they must stay stable.
 * @constant {Object<string, string>}
 */
const OUTCOMES = {completed:T('status.completed'),failed:T('status.failed'),timeout:T('status.timeout'),cancelled:T('status.cancelled'),interrupted:T('status.interrupted'),skipped:T('status.skipped'),running:T('status.running')};
/**
 * Persisted sessions and settings. `active` is the in-memory monitoring run;
 * `starting` guards double starts; storageOK/settingsOK track storage failures.
 */
let sessions = [], settings = {...DEFAULTS}, active = null, starting = false, storageOK = true, settingsOK = true;
/**
 * UI state: selected session scope, outcome filter, page index and wake lock.
 */
let scope = 'all', filter = 'all', page = 1, wakeLock = null, wakePending = false, toastTimer, refreshTimer, initialized = false;
/**
 * Escape text before inserting it into innerHTML.
 * @param {*} value Value to escape.
 * @returns {string} HTML-safe string.
 */
const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
/**
 * Format a number with a fixed number of decimals, or an em dash if invalid.
 * @param {number} value Measurement.
 * @param {number} [decimals] Decimal places.
 * @returns {string} Localised number or '—'.
 */
const number = (value, decimals = 1) => Number.isFinite(value) ? value.toLocaleString(undefined,{minimumFractionDigits:decimals,maximumFractionDigits:decimals}) : '—';
/**
 * Format a timestamp in the user's locale with seconds and time zone.
 * @param {number} value Epoch milliseconds.
 * @returns {string} Formatted date and time.
 */
const dateTime = value => new Date(value).toLocaleString(undefined,{year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',timeZoneName:'short'});
/**
 * Format only the time portion of a timestamp.
 * @param {number} value Epoch milliseconds.
 * @returns {string} HH:MM:SS in the user's locale.
 */
const shortTime = value => new Date(value).toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
/**
 * Generate a unique id, preferring crypto.randomUUID when available.
 * @returns {string} Unique id.
 */
const uid = () => crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
/**
 * Build an SVG icon that references one of the inline <symbol> definitions.
 * @param {string} name Symbol suffix, e.g. 'down'.
 * @returns {string} SVG markup.
 */
const icon = name => `<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;
/**
 * Render a coloured status badge.
 * @param {string} status Outcome key.
 * @returns {string} Badge markup.
 */
const badge = status => `<span class="status ${escapeHTML(status)}"><i></i>${escapeHTML(OUTCOMES[status] || status)}</span>`;
/**
 * Arithmetic mean of numeric samples.
 * @param {number[]} values Samples.
 * @returns {number|null} Mean, or null when there are no samples.
 */
const mean = values => values.length ? values.reduce((a,b) => a+b,0)/values.length : null;
/**
 * Format a millisecond duration as a compact h/m/s string.
 * @param {number} ms Duration.
 * @returns {string} Human-readable duration.
 */
const elapsed = ms => {const s = Math.max(0,Math.ceil(ms/1000));return s >= 3600 ? `${Math.floor(s/3600)}h ${Math.floor(s%3600/60)}m` : `${Math.floor(s/60)}m ${String(s%60).padStart(2,'0')}s`;};
/**
 * Format bytes as MB or GB.
 * @param {number} bytes Byte count.
 * @returns {string} Human-readable size.
 */
const bytesLabel = bytes => bytes >= 1e9 ? `${number(bytes/1e9,2)} GB` : `${number(bytes/1e6,0)} MB`;
/**
 * Show the transient toast, replacing any previous message.
 * @param {string} message Message to display.
 * @returns {void}
 */
function toast(message){$('toast').textContent=message;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,4500);}
/**
 * Show a persistent storage warning banner.
 * @param {string} message Warning text.
 * @returns {void}
 */
function storageWarning(message){$('storage-warning').textContent=message;$('storage-warning').hidden=false;}
/**
 * Validate a configuration object before persisting or using it.
 * @param {Object} c Candidate settings.
 * @returns {boolean} True when every field is in range.
 */
function validSettings(c){return c && typeof c.name==='string' && c.name.length<=60 && Number.isInteger(c.interval) && c.interval>=15 && c.interval<=3600 && Number.isInteger(c.duration) && c.duration>=60 && c.duration<=86400 && Object.hasOwn(SIZES,c.size) && [10,20,30,60].includes(c.timeout);}
/**
 * Validate one restored test record.
 * @param {Object} t Candidate test.
 * @returns {boolean} True when the record has a supported shape.
 */
function validTest(t){return t && typeof t.id==='string' && Number.isFinite(t.startedAt) && Number.isFinite(t.scheduledAt) && Object.hasOwn(OUTCOMES,t.status) && [t.download,t.upload,t.latency,t.jitter].every(v=>v===null || (Number.isFinite(v)&&v>=0)) && Array.isArray(t.errors) && t.errors.every(e=>typeof e==='string') && (t.endedAt===null || Number.isFinite(t.endedAt));}
/**
 * Validate a restored session, including all of its tests.
 * @param {Object} s Candidate session.
 * @returns {boolean} True when the session is safe to render.
 */
function validSession(s){return s && typeof s.id==='string' && typeof s.name==='string' && validSettings(s.config) && Number.isFinite(s.startedAt) && Number.isFinite(s.plannedEnd) && (s.endedAt===null || Number.isFinite(s.endedAt)) && ['running','completed','stopped','interrupted'].includes(s.status) && Array.isArray(s.tests) && s.tests.every(validTest);}
/**
 * Read sessions and settings from localStorage. Corrupted data is ignored and
 * left untouched so it can be recovered manually.
 * @returns {void}
 */
function load(){
  // Validate saved JSON before trusting it; corrupted data is left untouched.
  try{const raw=localStorage.getItem(DATA_KEY);if(raw!==null){const parsed=JSON.parse(raw);if(parsed.version!==1 || !Array.isArray(parsed.sessions) || !parsed.sessions.every(validSession))throw Error('Invalid history');sessions=parsed.sessions;}}
  catch{storageOK=false;storageWarning(T('storage.history'));}
  try{const raw=localStorage.getItem(SETTINGS_KEY);if(raw!==null){const parsed=JSON.parse(raw);if(!validSettings(parsed))throw Error('Invalid settings');settings=parsed;}}
  catch{settingsOK=false;storageWarning(T('storage.settings'));}
}
/**
 * Persist all sessions. On failure the app switches to memory-only mode.
 * @returns {void}
 */
function persist(){
  // Storage failures switch the app to memory-only mode.
  if(!storageOK)return;try{localStorage.setItem(DATA_KEY,JSON.stringify({version:1,sessions}));}catch{storageOK=false;storageWarning(T('storage.full'));}}
/**
 * Persist the current configuration.
 * @returns {void}
 */
function saveSettings(){if(!settingsOK)return;try{localStorage.setItem(SETTINGS_KEY,JSON.stringify(settings));}catch{settingsOK=false;storageWarning(T('storage.saveSettings'));}}
/**
 * Mark sessions and tests that were still running when the page closed as
 * interrupted, so history never shows a test that can never finish.
 * @returns {void}
 */
function recover(){let changed=false;for(const s of sessions){if(s.status!=='running')continue;s.status='interrupted';s.endedAt=Date.now();for(const t of s.tests){if(t.status==='running'){t.status='interrupted';t.endedAt=Date.now();t.errors.push(T('error.recover'));}}changed=true;}if(changed)persist();}
/**
 * Sessions visible under the current scope filter.
 * @returns {Object[]} Matching sessions.
 */
function scopedSessions(){return sessions.filter(s=>scope==='all'||s.id===scope);}
/**
 * Flatten visible sessions into test records, newest first.
 * @returns {Object[]} Test records with an attached `session` reference.
 */
function records(){return scopedSessions().flatMap(s=>s.tests.map(t=>({...t,session:s}))).sort((a,b)=>b.startedAt-a.startedAt);}
/**
 * Compute averages and success counts for a set of test records.
 * @param {Object[]} rows Test records.
 * @returns {{download: number|null, upload: number|null, latency: number|null, good: number, total: number, errors: number}}
 */
function selectedStats(rows){const done=rows.filter(t=>!['running','skipped','cancelled','interrupted'].includes(t.status));return {download:mean(rows.filter(t=>Number.isFinite(t.download)).map(t=>t.download)),upload:mean(rows.filter(t=>Number.isFinite(t.upload)).map(t=>t.upload)),latency:mean(rows.filter(t=>Number.isFinite(t.latency)).map(t=>t.latency)),good:done.filter(t=>t.status==='completed').length,total:done.length,errors:done.filter(t=>t.status!=='completed').length};}
/**
 * Rebuild the history list, filter controls and pagination from app state.
 * @returns {void}
 */
function render(){
  // Rebuild the history view from the current scope and filters.
  const options=sessions.slice().reverse();
  if(scope!=='all'&&!sessions.some(s=>s.id===scope))scope='all';
  $('session-filter').innerHTML='<option value="all">'+T('session.all')+'</option>'+options.map(s=>`<option value="${escapeHTML(s.id)}">${escapeHTML(s.name)} · ${escapeHTML(new Date(s.startedAt).toLocaleDateString(undefined,{month:'short',day:'numeric'}))}</option>`).join('');
  $('session-filter').value=scope;
  const rows=records();
  $('test-count').textContent=T(rows.length===1?'count.one':'count.many',{n:rows.length});
  $('export-button').disabled=!rows.length;
  const visible=rows.filter(t=>filter==='all'||(filter==='completed'?t.status==='completed':!['completed','running'].includes(t.status)));
  const pages=Math.max(1,Math.ceil(visible.length/8));page=Math.min(page,pages);
  $('test-rows').innerHTML=visible.slice((page-1)*8,page*8).map(t=>`<li><button class="test-row" data-test="${escapeHTML(t.id)}" aria-label="${T('row.aria',{time:escapeHTML(dateTime(t.startedAt)),outcome:escapeHTML(OUTCOMES[t.status]),down:number(t.download),up:number(t.upload),lat:number(t.latency,0)})}"><span class="test-time"><strong>${escapeHTML(shortTime(t.startedAt))}</strong><small>${escapeHTML(new Date(t.startedAt).toLocaleDateString(undefined,{month:'short',day:'numeric'}))}</small></span><span class="test-metrics"><span><small>${icon('down')}${T('phase.download')}</small><strong>${number(t.download)}<span>${t.download===null?'':'Mbps'}</span></strong></span><span><small>${icon('up')}${T('phase.upload')}</small><strong>${number(t.upload)}<span>${t.upload===null?'':'Mbps'}</span></strong></span><span><small>${icon('clock')}${T('phase.latency')}</small><strong>${number(t.latency,0)}<span>${t.latency===null?'':'ms'}</span></strong></span></span><span class="test-outcome">${badge(t.status)}${icon('chevron')}</span></button></li>`).join('');
  $('history-results').hidden=!visible.length;$('history-empty').hidden=!!visible.length;
  $('history-pagination').hidden=pages<=1;
  document.querySelector('.list-filters').hidden=!sessions.length;
  $('empty-title').textContent=T(rows.length?'empty.nomatch':active?'empty.starting':'empty.none');
  $('empty-copy').textContent=T(rows.length?'empty.nomatchCopy':'empty.copy');
  $('result-range').textContent=visible.length?T('range.show',{a:(page-1)*8+1,b:Math.min(page*8,visible.length),n:visible.length}):'No tests recorded';
  $('page-label').textContent=`${page} / ${pages}`;$('previous-page').disabled=page<=1;$('next-page').disabled=page>=pages;
  renderStatus();
}
/**
 * Update the start/stop control and the live monitoring status line.
 * @returns {void}
 */
function renderStatus(){
  // Keep the status line fresh once per second while monitoring.
  const running=!!active,label=T(running?'stop':'start');
  $('start-button').className=`monitor-button${running?' is-running':''}`;
  $('start-button').setAttribute('aria-label',label);
  $('start-button').innerHTML=`<span class="control-orb">${icon(running?'stop':'play')}</span><span class="control-label">${label}</span>`;
  $('start-button').disabled=starting||!initialized||!!active?.stopping;
  $('settings-button').disabled=running||starting;
  $('run-status').hidden=!running;
  if(running){
    const s=active.session,count=active.running.size,next=count>1?T('run.tests',{n:count}):count?active.running.values().next().value:active.nextAt<s.plannedEnd?T('run.next',{time:elapsed(active.nextAt-Date.now())}):T('run.waiting');
    $('run-state').textContent=active.stopping?T('run.stopping'):next;
    $('run-timing').textContent=T('run.remaining',{time:elapsed(s.plannedEnd-Date.now())});
  }
}
/**
 * Populate the configuration dialog from current settings and open it.
 * @returns {void}
 */
function openSettings(){if(active||starting)return;const c=settings;$('config-name').value=c.name;$('interval-unit').value=c.interval%60===0?'60':'1';$('config-interval').value=c.interval/Number($('interval-unit').value);$('duration-unit').value=c.duration%3600===0?'3600':'60';$('config-duration').value=c.duration/Number($('duration-unit').value);$('config-size').querySelector(`input[value="${c.size}"]`).checked=true;$('config-timeout').value=c.timeout;$('settings-error').hidden=true;updatePlan();$('settings-dialog').showModal();}
/**
 * Read the configuration dialog into a settings object.
 * @returns {Object} Candidate settings. Callers must run validSettings().
 */
function formConfig(){return {name:$('config-name').value.trim(),interval:Number($('config-interval').value)*Number($('interval-unit').value),duration:Number($('config-duration').value)*Number($('duration-unit').value),size:$('config-size').querySelector('input:checked').value,timeout:Number($('config-timeout').value)};}
/**
 * Preview how many tests the current configuration would run and how much
 * transfer data that implies.
 * @returns {void}
 */
function updatePlan(){const c=formConfig();if(!validSettings(c)){$('plan-summary').textContent=T('plan.invalid');$('plan-data').textContent=T('plan.invalidData');return;}const count=Math.ceil(c.duration/c.interval),size=SIZES[c.size];$('plan-summary').textContent=T('plan.summary',{n:count.toLocaleString(),time:elapsed(c.duration*1000)});$('plan-data').textContent=T('plan.data',{data:bytesLabel(count*(size.down+size.up))});}
/**
 * Request a screen wake lock. Best-effort: only available in secure contexts
 * and while the tab is visible.
 * @returns {Promise<void>}
 */
async function requestWake(){
  if(!active||document.visibilityState!=='visible'||wakeLock||wakePending)return;
  // Wake Lock is best-effort and only available in secure contexts.
  if(!('wakeLock' in navigator)||!window.isSecureContext){$('wake-status').textContent=T('wake.unavailable');$('wake-warning').textContent=T('wake.unavailableMsg');$('wake-warning').hidden=false;return;}
  wakePending=true;
  try{const lock=await navigator.wakeLock.request('screen');if(!active){await lock.release();return;}wakeLock=lock;$('wake-status').textContent=T('wake.active');$('wake-warning').hidden=true;lock.addEventListener('release',()=>{if(wakeLock!==lock)return;wakeLock=null;if(active){$('wake-status').textContent=T('wake.released');$('wake-warning').textContent=T('wake.releasedMsg');$('wake-warning').hidden=false;}});}
  catch{$('wake-status').textContent=T('wake.denied');$('wake-warning').textContent=T('wake.deniedMsg');$('wake-warning').hidden=false;}
  finally{wakePending=false;}
}
/**
 * Release the wake lock and restore the default status text.
 * @returns {Promise<void>}
 */
async function releaseWake(){const lock=wakeLock;wakeLock=null;if(lock)try{await lock.release();}catch{}$('wake-status').textContent=T('wake.auto');$('wake-warning').hidden=true;}
/**
 * Create an error tagged with a stable `kind` so callers can distinguish
 * cancellations, timeouts and failures.
 * @param {string} kind Outcome category.
 * @param {string} message Human-readable reason.
 * @returns {Error & {kind: string}}
 */
function issue(type,message){const error=new Error(message);error.kind=type;return error;}
/**
 * Perform a single latency, download or upload measurement.
 * @param {'latency'|'download'|'upload'} kind Transfer type.
 * @param {number} bytes Payload size (0 for latency).
 * @param {Object} run Active monitoring run.
 * @returns {Promise<number>} Milliseconds for latency, otherwise Mbps.
 */
async function transfer(kind,bytes,run){
  if(run.controller.signal.aborted||Date.now()>=run.session.plannedEnd)throw issue('cancelled',run.reason||T('error.duration'));
  const controller=new AbortController();let timedOut=false;
  const onAbort=()=>controller.abort();run.controller.signal.addEventListener('abort',onAbort,{once:true});
  const timeout=setTimeout(()=>{timedOut=true;controller.abort();},run.session.config.timeout*1000);
  // Cache-busting query prevents a cached payload from faking a transfer.
  const url=kind==='download'?`${BASE}speedtest-${bytes/1000000}mb.bin?nc=${uid()}`:`${ENDPOINT}/${kind==='upload'?'__up':'__down'}?bytes=${bytes}&nc=${uid()}`;
  let body;
  // Random bytes avoid compression shrinking the measured upload.
  if(kind==='upload'){body=new Uint8Array(bytes);for(let offset=0;offset<bytes;offset+=65536)crypto.getRandomValues(body.subarray(offset,Math.min(bytes,offset+65536)));}
  const start=performance.now(),wallStart=Date.now();
  try{
    const response=await fetch(url,{method:kind==='upload'?'POST':'GET',...(body?{body,headers:{'Content-Type':'text/plain'}}:{}),mode:'cors',cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:controller.signal});
    if(!response.ok)throw issue('failed',T('error.http',{status:response.status}));
    const buffer=await response.arrayBuffer();
    if(run.controller.signal.aborted||Date.now()>=run.session.plannedEnd)throw issue('cancelled',run.reason||T('error.duration'));
    const ms=Math.max(.1,performance.now()-start);
    if(timedOut||ms>run.session.config.timeout*1000)throw issue('timeout',T('error.timeout',{n:run.session.config.timeout}));
    // Wall-clock drift far beyond the monotonic timer means the tab slept.
    if(Date.now()-wallStart>ms+1500)throw issue('failed',T('error.interrupted'));
    if(kind==='download'&&buffer.byteLength!==bytes)throw issue('failed',T('error.incomplete',{a:buffer.byteLength,b:bytes}));
    if(kind==='upload'){const accepted=response.headers.get('cf-meta-upload-bytes');if(accepted!==null&&Number(accepted)!==bytes)throw issue('failed',T('error.accepted',{a:accepted,b:bytes}));}
    // Latency is milliseconds; throughput is bits per second.
    return kind==='latency'?ms:bytes*8/(ms*1000);
  }catch(error){if(run.controller.signal.aborted)throw issue('cancelled',run.reason||T('error.stopped'));if(timedOut)throw issue('timeout',T('error.timeout',{n:run.session.config.timeout}));if(error.kind)throw error;throw issue('failed',T(navigator.onLine?'error.network':'error.offline'));}
  finally{clearTimeout(timeout);run.controller.signal.removeEventListener('abort',onAbort);}
}
/**
 * Create a test record in the running state.
 * @param {number} scheduledAt Planned start timestamp.
 * @returns {Object} New test record.
 */
function newTest(scheduledAt){return {id:uid(),scheduledAt,startedAt:Date.now(),endedAt:null,status:'running',download:null,upload:null,latency:null,jitter:null,errors:[]};}
/**
 * Run one full check-in: 3 latency samples, then download and upload.
 * Partial failures are recorded but do not abort the remaining phases.
 * @param {Object} run Active monitoring run.
 * @param {number} scheduledAt Planned start timestamp.
 * @returns {Promise<void>}
 */
async function performTest(run,scheduledAt){
  const t=newTest(scheduledAt);let phase=T('phase.latency');run.session.tests.push(t);run.running.set(t.id,phase);
  const failures=[];
  try{
    persist();render();
    const samples=[];
    for(let i=0;i<3;i++)samples.push(await transfer('latency',0,run));
    t.latency=mean(samples);t.jitter=mean(samples.slice(1).map((v,i)=>Math.abs(v-samples[i])));render();
    for(const [kind,bytes] of [['download',SIZES[run.session.config.size].down],['upload',SIZES[run.session.config.size].up]]){
      phase=T(kind==='download'?'phase.downloading':'phase.uploading');run.running.set(t.id,phase);renderStatus();
      try{t[kind]=await transfer(kind,bytes,run);}catch(e){if(e.kind==='cancelled')throw e;failures.push(e.kind);t.errors.push(`${T(kind==='download'?'phase.download':'phase.upload')}: ${e.message}`);}render();
    }
    t.status=failures.includes('timeout')?'timeout':failures.length?'failed':'completed';
  }catch(e){t.status=e.kind==='cancelled'?'cancelled':e.kind==='timeout'?'timeout':'failed';t.errors.push(`${phase}: ${e.message}`);}
  finally{t.endedAt=Date.now();run.running.delete(t.id);persist();render();}
}
/**
 * Wait until a timestamp while also resolving immediately on abort.
 * @param {number} time Target timestamp.
 * @param {Object} run Active monitoring run.
 * @returns {Promise<void>}
 */
function sleepUntil(time,run){return new Promise(resolve=>{const done=()=>{clearTimeout(timer);run.controller.signal.removeEventListener('abort',done);resolve();};const timer=setTimeout(done,Math.max(0,time-Date.now()));if(run.controller.signal.aborted)done();else run.controller.signal.addEventListener('abort',done,{once:true});});}
/**
 * Record a scheduled slot that was missed (e.g. during device sleep).
 * @param {Object} run Active monitoring run.
 * @param {number} index Slot index.
 * @param {string} message Reason shown in the detail dialog.
 * @returns {void}
 */
function addSkipped(run,index,message){const at=run.session.startedAt+index*run.session.config.interval*1000;const t=newTest(at);Object.assign(t,{startedAt:at,endedAt:at,status:'skipped',errors:[message]});run.session.tests.push(t);}
/**
 * Drive one monitoring session on a fixed cadence. Slots are anchored to the
 * session start time; missed slots are recorded, never replayed.
 * @returns {Promise<void>}
 */
async function monitor(){
  if(storageOK)load();recover();
  const now=Date.now(),session={id:uid(),name:settings.name||T('default.session',{n:sessions.length+1}),config:{...settings},startedAt:now,plannedEnd:now+settings.duration*1000,endedAt:null,status:'running',tests:[]};
  const run={session,controller:new AbortController(),running:new Map(),pending:new Set(),nextAt:now,reason:'',stopping:false};
  active=run;sessions.push(session);scope=session.id;filter='all';page=1;updateTabs();starting=false;persist();render();requestWake();refreshTimer=setInterval(renderStatus,1000);
  const durationTimer=setTimeout(()=>{run.reason=T('error.duration');run.controller.abort();},session.config.duration*1000);
  let index=0;
  try{
    // Slots are anchored to the original start time for a steady cadence.
    while(!run.controller.signal.aborted){
      const scheduledAt=now+index*session.config.interval*1000;run.nextAt=scheduledAt;
      if(scheduledAt>=session.plannedEnd){await sleepUntil(session.plannedEnd,run);break;}
      await sleepUntil(scheduledAt,run);
      if(run.controller.signal.aborted||Date.now()>=session.plannedEnd)break;
      // If we woke late, record the missed slots rather than replaying them.
      if(Date.now()-scheduledAt>Math.min(5000,session.config.interval*1000/2)){
        const next=Math.ceil((Date.now()-now)/(session.config.interval*1000));
        while(index<next && now+index*session.config.interval*1000<session.plannedEnd){addSkipped(run,index,T('error.missed'));index++;}persist();render();continue;
      }
      // Tests may overlap; pending promises are awaited on shutdown.
      const task=performTest(run,scheduledAt).catch(error=>{session.status='interrupted';run.reason=T('error.interruptedSession',{message:error.message});run.controller.abort();toast(run.reason);}).finally(()=>run.pending.delete(task));
      run.pending.add(task);index++;
      run.nextAt=now+index*session.config.interval*1000;persist();render();
    }
    // Fill in slots skipped near the planned end of the session.
    if(!run.stopping&&Date.now()>=session.plannedEnd){while(now+index*session.config.interval*1000<session.plannedEnd){addSkipped(run,index,T('error.missedEnd'));index++;}}
  }catch(error){session.status='interrupted';toast(T('error.interruptedSession',{message:error.message}));}
  finally{
    clearTimeout(durationTimer);clearInterval(refreshTimer);
    run.reason ||= session.status==='interrupted'?T('status.interrupted')+'.':T('error.duration');
    run.controller.abort();await Promise.all(run.pending);
    if(session.status!=='interrupted')session.status=run.stopping?'stopped':'completed';
    session.endedAt=Date.now();active=null;await releaseWake();persist();render();toast(T(session.status==='completed'?'toast.done':session.status==='stopped'?'toast.stopped':'toast.interrupted'));
  }
}
/**
 * Start a session, using the Web Locks API to prevent two tabs monitoring at
 * the same time.
 * @returns {Promise<void>}
 */
async function startMonitoring(){
  if(active||starting)return;starting=true;renderStatus();
  try{if(navigator.locks){await navigator.locks.request('netcheck.monitor.v1',{ifAvailable:true},async lock=>{if(!lock){toast(T('toast.otherTab'));return;}await monitor();});}else{toast(T('toast.noTabs'));await monitor();}}
  catch(error){toast(T('toast.cantStart',{message:error.message}));}
  finally{starting=false;renderStatus();}
}
/**
 * Request a graceful stop; in-flight transfers are aborted via the run's
 * AbortController.
 * @returns {void}
 */
function stopMonitoring(){if(!active)return;active.stopping=true;active.reason=T('error.stopped');active.controller.abort();renderStatus();}
/**
 * Keep the outcome <select> in sync with the `filter` state variable.
 * @returns {void}
 */
function updateTabs(){$('outcome-filter').value=filter;}
/**
 * Open the detail dialog for one recorded test.
 * @param {string} id Test id.
 * @returns {void}
 */
function showDetail(id){const t=records().find(t=>t.id===id);if(!t)return;$('detail-time').textContent=dateTime(t.startedAt);$('detail-body').innerHTML=badge(t.status)+`<div class="detail-grid"><div><small>${T('detail.download')}</small><strong>${number(t.download)}</strong></div><div><small>${T('detail.upload')}</small><strong>${number(t.upload)}</strong></div><div><small>${T('detail.latency')}</small><strong>${number(t.latency)}</strong></div><div><small>${T('detail.jitter')}</small><strong>${number(t.jitter)}</strong></div></div><p class="detail-meta">${T('detail.session',{name:escapeHTML(t.session.name)})}<br>${T('detail.scheduled',{time:escapeHTML(dateTime(t.scheduledAt))})}<br>${T('detail.elapsed',{time:t.endedAt?elapsed(t.endedAt-t.startedAt):T('detail.progress')})}<br>${T('detail.profile',{size:escapeHTML(t.session.config.size),timeout:t.session.config.timeout})}</p><div class="detail-errors" style="margin-top:15px">${t.errors.length?t.errors.map(escapeHTML).join('<br>'):t.status==='running'?T('detail.pending'):T('detail.noErrors')}</div>`;$('detail-dialog').showModal();}
/**
 * Trigger a browser download from generated text content.
 * @param {string} content File contents.
 * @param {string} type MIME type.
 * @param {string} extension File extension.
 * @returns {void}
 */
function downloadFile(content,type,extension){const url=URL.createObjectURL(new Blob([content],{type}));const link=document.createElement('a');link.href=url;link.download=`netcheck-report-${new Date().toISOString().slice(0,10)}.${extension}`;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);toast(T('toast.downloaded'));}
/**
 * Quote a CSV cell and neutralise leading formula characters.
 * @param {*} value Cell value.
 * @returns {string} Quoted, safe CSV cell.
 */
function csvCell(value){let text=String(value??'');if(/^[\s]*[=+\-@]/.test(text))text="'"+text;return '"'+text.replaceAll('"','""')+'"';}
/**
 * Export all measurements in the selected scope as CSV.
 * @returns {void}
 */
function exportCSV(){
  // Guard against spreadsheet formula injection in user-supplied fields.
  const rows=records().slice().reverse();const headers=['Session','Session ID','Session outcome','Scheduled (UTC)','Started (UTC)','Finished (UTC)','Outcome','Download Mbps','Upload Mbps','HTTP latency ms','HTTP jitter ms','Elapsed seconds','Errors','Interval seconds','Monitoring duration seconds','Timeout seconds','Transfer profile','Endpoint'];const data=rows.map(t=>[t.session.name,t.session.id,t.session.status,new Date(t.scheduledAt).toISOString(),new Date(t.startedAt).toISOString(),t.endedAt?new Date(t.endedAt).toISOString():'',t.status,t.download,t.upload,t.latency,t.jitter,t.endedAt?(t.endedAt-t.startedAt)/1000:'',t.errors.join(' | '),t.session.config.interval,t.session.config.duration,t.session.config.timeout,t.session.config.size,ENDPOINT]);downloadFile('\uFEFF'+[headers,...data].map(r=>r.map(csvCell).join(',')).join('\r\n'),'text/csv;charset=utf-8','csv');}
/**
 * Build and download a standalone, print-friendly HTML report.
 * @returns {void}
 */
function exportHTML(){
  const rows=records().slice().reverse(),stats=selectedStats(rows),scopeName=scope==='all'?'All sessions':scopedSessions()[0]?.name||'Selected session';
  const html=`<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>NetCheck network report</title><style>body{font:14px system-ui,sans-serif;color:#243c30;max-width:1100px;padding:35px;margin:auto;line-height:1.6}h1{font-size:32px;letter-spacing:-1px;margin-bottom:0}h2{font-size:18px;margin-top:32px}p{color:#697a70}.metrics{display:flex;flex-wrap:wrap;gap:16px;margin:25px 0}.metrics div{padding:18px;border:1px solid #dfe8e1;border-radius:9px;flex:1;min-width:150px}.metrics strong{font-size:25px;display:block}.metrics small{color:#697a70}table{border-collapse:collapse;width:100%;font-size:11px}th,td{text-align:left;padding:11px 9px;border-bottom:1px solid #e2e9e4;vertical-align:top;overflow-wrap:anywhere}th{background:#f1f6f2}small{color:#75867b}.scroll{overflow:auto}.error{color:#a34b41}.foot{font-size:11px;margin-top:25px}li{margin-bottom:10px;overflow-wrap:anywhere}@media print{body{padding:0;font-size:11px}.scroll{overflow:visible}thead{display:table-header-group}tr{break-inside:avoid}th,td{padding:7px 5px;font-size:9px}a{color:inherit}.metrics{break-inside:avoid}@page{size:landscape;margin:15mm}}</style></head><body><small>NETCHECK / NETWORK MONITORING</small><h1>Your connection, over time.</h1><p>${escapeHTML(scopeName)} · Generated ${escapeHTML(dateTime(Date.now()))} · ${rows.length} recorded checks</p><div class="metrics"><div><small>Average download</small><strong>${number(stats.download)} Mbps</strong></div><div><small>Average upload</small><strong>${number(stats.upload)} Mbps</strong></div><div><small>Average HTTP latency</small><strong>${number(stats.latency)} ms</strong></div><div><small>Successful tests</small><strong>${stats.total?number(stats.good/stats.total*100,0)+'%':'—'}</strong><small>${stats.good} of ${stats.total} finished checks</small></div></div><h2>Session configuration</h2><ul>${scopedSessions().map(s=>`<li><strong>${escapeHTML(s.name)}</strong> · ${escapeHTML(s.status)}<br><small>Started ${escapeHTML(dateTime(s.startedAt))} · ${s.endedAt?'Ended '+escapeHTML(dateTime(s.endedAt)):'Still active at export'}<br>Interval ${s.config.interval}s · Planned duration ${elapsed(s.config.duration*1000)} · Request timeout ${s.config.timeout}s · ${escapeHTML(s.config.size)} transfers (${bytesLabel(SIZES[s.config.size].down)} down / ${bytesLabel(SIZES[s.config.size].up)} up)</small></li>`).join('')}</ul><h2>Every check-in</h2><div class="scroll"><table><thead><tr><th>Session / time</th><th>Download<br>Mbps</th><th>Upload<br>Mbps</th><th>HTTP latency<br>ms</th><th>Jitter<br>ms</th><th>Outcome</th><th>Errors / notes</th></tr></thead><tbody>${rows.map(t=>`<tr><td>${escapeHTML(t.session.name)}<br><small>${escapeHTML(dateTime(t.startedAt))}<br>Scheduled: ${escapeHTML(dateTime(t.scheduledAt))}<br>${t.endedAt?'Elapsed: '+elapsed(t.endedAt-t.startedAt):'In progress at export'}</small></td><td>${number(t.download)}</td><td>${number(t.upload)}</td><td>${number(t.latency)}</td><td>${number(t.jitter)}</td><td>${escapeHTML(OUTCOMES[t.status])}</td><td class="${t.errors.length?'error':''}">${t.errors.length?t.errors.map(escapeHTML).join('<br>'):'—'}</td></tr>`).join('')}</tbody></table></div><p class="foot">Method: 3 HTTP round trips, followed by one fixed-size download and upload against ${ENDPOINT}. Throughput includes request overhead; this is a browser estimate, not a guaranteed line rate or ICMP ping. Jitter is the mean absolute difference between consecutive HTTP round trips. Averages use available measurements, including partial tests. Success rate excludes running, cancelled, interrupted, and skipped tests. Missing values are not zeroes. Device sleep, browser throttling, server availability, and other traffic can affect results. No tests resume automatically after the page closes.</p><p class="foot">To save as PDF, use your browser’s Print command and choose Save as PDF.</p></body></html>`;
  downloadFile(html,'text/html;charset=utf-8','html');
}
$('settings-button').addEventListener('click',openSettings);
$('start-button').addEventListener('click',()=>active?stopMonitoring():openSettings());
$('settings-form').addEventListener('input',updatePlan);
$('settings-form').addEventListener('submit',event=>{event.preventDefault();const c=formConfig();if(!validSettings(c)){$('settings-error').textContent=T('settings.error');$('settings-error').hidden=false;return;}settings=c;saveSettings();$('settings-dialog').close();if(event.submitter?.value==='start')startMonitoring();else toast(T('toast.saved'));});
document.querySelectorAll('[data-close]').forEach(b=>b.addEventListener('click',()=>b.closest('dialog').close()));
$('outcome-filter').addEventListener('change',event=>{filter=event.target.value;page=1;render();});
$('session-filter').addEventListener('change',event=>{scope=event.target.value;page=1;render();});
$('previous-page').addEventListener('click',()=>{page--;render();});$('next-page').addEventListener('click',()=>{page++;render();});
$('test-rows').addEventListener('click',event=>{const b=event.target.closest('[data-test]');if(b)showDetail(b.dataset.test);});
$('export-button').addEventListener('click',()=>{$('export-summary').textContent=`${records().length} checks · ${scope==='all'?T('report.allSessions'):scopedSessions()[0]?.name}`;$('export-dialog').showModal();});
$('export-csv').addEventListener('click',exportCSV);$('export-html').addEventListener('click',exportHTML);
document.addEventListener('visibilitychange',()=>{if(!active)return;if(document.visibilityState==='visible'){if(wakeLock){$('wake-status').textContent=T('wake.active');$('wake-warning').hidden=true;}else requestWake();renderStatus();}else{$('wake-status').textContent=T('wake.hidden');$('wake-warning').textContent=T('wake.hiddenMsg');$('wake-warning').hidden=false;}});
window.addEventListener('beforeunload',event=>{if(active){event.preventDefault();event.returnValue='';}});
// Another tab changed storage: refresh our read-only view when idle.
window.addEventListener('storage',event=>{if((event.key===DATA_KEY||event.key===SETTINGS_KEY||event.key===null)&&!active&&!starting){load();render();}});
window.addEventListener('online',()=>{if(active)toast(T('toast.online'));});
/**
 * Load saved state, recover interrupted runs and perform the first render.
 * @returns {Promise<void>}
 */
async function initialize(){load();try{if(navigator.locks)await navigator.locks.request('netcheck.monitor.v1',{ifAvailable:true},lock=>{if(lock)recover();});else recover();}catch{storageWarning(T('toast.noTabs'));}initialized=true;render();}
initialize();


/* -------------------------------------------------------------------------
 * Shared shell: language menu, sharing, contact, service worker.
 * ---------------------------------------------------------------------- */
(function () {
  const sel = $('langSelect');
  if (!sel) return;
  const btn = sel.querySelector('.lang-btn');
  const menu = sel.querySelector('.lang-menu');
  if (!btn || !menu) return;
  btn.addEventListener('click', () => {
    const open = menu.hidden;
    menu.hidden = !open;
    btn.setAttribute('aria-expanded', String(open));
  });
  menu.addEventListener('click', event => {
    const option = event.target.closest('[data-value]');
    if (!option) return;
    const url = new URL(option.dataset.value, location.href);
    url.search = location.search;
    location.href = url.href;
  });
  document.addEventListener('click', event => {
    if (!sel.contains(event.target)) {
      menu.hidden = true;
      btn.setAttribute('aria-expanded', 'false');
    }
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !menu.hidden) {
      menu.hidden = true;
      btn.setAttribute('aria-expanded', 'false');
      btn.focus();
    }
  });
})();

/**
 * Share the current page with the native share sheet, falling back to the
 * clipboard and finally to a toast containing the URL.
 * @returns {Promise<void>}
 */
async function shareNetCheck() {
  const data = { title: document.title, text: T('nav.share'), url: location.href.split('#')[0] };
  try {
    if (navigator.share) { await navigator.share(data); return; }
    await navigator.clipboard.writeText(data.url);
    toast(T('share.copied'));
  } catch (error) {
    if (error && error.name === 'AbortError') return;
    try { await navigator.clipboard.writeText(data.url); toast(T('share.copied')); }
    catch { toast(data.url); }
  }
}
['shareBtn', 'footShare'].forEach(id => { const b = $(id); if (b) b.addEventListener('click', shareNetCheck); });

(function () {
  const dialog = $('contact-dialog');
  if (!dialog) return;
  const open = () => dialog.showModal();
  ['contactBtn'].forEach(id => { const b = $(id); if (b) b.addEventListener('click', open); });
  dialog.querySelectorAll('[data-close-contact]').forEach(b => b.addEventListener('click', () => dialog.close()));
  const form = $('contactForm');
  if (!form) return;
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const status = $('contactStatus');
    const send = $('cfSend');
    const name = $('cfName').value.trim();
    const email = $('cfEmail').value.trim();
    const message = $('cfMessage').value.trim();
    const fail = key => { status.hidden = false; status.className = 'cStatus err'; status.textContent = T(key); };
    if (!name) return fail('contact.errName');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail('contact.errEmail');
    if (message.length < 10) return fail('contact.errMessage');
    send.disabled = true;
    const label = send.querySelector('span');
    const old = label ? label.textContent : '';
    if (label) label.textContent = T('contact.sending');
    try {
      const body = new URLSearchParams({
        name, email, message: 'NetCheck / ' + message,
        website: form.querySelector('[name="website"]').value || ''
      });
      const response = await fetch('https://jctansg.alwaysdata.net/contact/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.ok) {
        form.reset();
        status.hidden = false;
        status.className = 'cStatus ok';
        status.textContent = T('contact.success');
        setTimeout(() => dialog.close(), 2200);
      } else fail('contact.error');
    } catch { fail('contact.error'); }
    finally {
      send.disabled = false;
      if (label) label.textContent = old;
    }
  });
})();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js').catch(() => {}));
}
