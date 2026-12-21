/* app.js -- Phase 4.4 UI integration, Phase 5.2: dynamic geometry via MicrostripGeometry (geometry.js).  The ONLY calculation entry point is MicrostripValidation.run(raw).  No demonstration data, no UI-side range table,
 * no unit conversion of inputs (the validation module converts mm/um/GHz).  Output values are only formatted for display. */
(()=>{
'use strict';
const V=window.MicrostripValidation,E=window.MicrostripEngine,P=window.MicrostripPresentation;
const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>Array.from(r.querySelectorAll(s));
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const MINUS=P.MINUS,NA='—',UNAV='Unavailable';
/* ---------- input contract: labels, units, validation-module field names (ranges live ONLY in the validation module) ---------- */
const F={
 er:{label:'Relative permittivity εᵣ',unit:'',vf:'er',def:'4.4',mat:true},
 tand:{label:'Loss tangent tan δ',unit:'',vf:'tand',def:'0.02',mat:true,loss:true},
 h:{label:'Substrate height h',unit:'mm',vf:'h_mm',def:'1.6',mat:true},
 t:{label:'Conductor thickness t',unit:'µm',vf:'t_um',def:'35',mat:true},
 sigma:{label:'Conductivity σ',unit:'S/m',vf:'sigma',def:'5.8e7',mat:true,loss:true,wide:true},
 z:{label:'Target impedance',unit:'Ω',vf:'z_target',def:'50',mode:'design'},
 w:{label:'Strip width W',unit:'mm',vf:'W_mm',def:'3.025191',mode:'analysis'},
 f0:{label:'Operating frequency',unit:'GHz',vf:'f0_GHz',def:'3'},
 theta:{label:'Electrical length',unit:'°',vf:'theta_deg',def:'90',mode:'design'},
 len:{label:'Physical length L',unit:'mm',vf:'L_mm',def:'13.605928',mode:'analysis'},
 zref:{label:'Port impedance',unit:'Ω',vf:'zref',def:'50'},
 fstart:{label:'Start frequency',unit:'GHz',vf:'sweep_start_GHz',def:'0.1'},
 fstop:{label:'Stop frequency',unit:'GHz',vf:'sweep_stop_GHz',def:'10'}
};
const KEYS=Object.keys(F),BYVF={};KEYS.forEach(k=>BYVF[F[k].vf]=k);
const PRESETS={fr4:{er:'4.4',tand:'0.02',h:'1.6',t:'35',sigma:'5.8e7'},ptfe:{er:'2.2',tand:'0.001',h:'1.6',t:'35',sigma:'5.8e7'}};
const S={page:'sim',mode:'design',loss:'low',preset:'fr4',geo:'3d',view:'s',fview:'E',marker:'f0',outcome:null,errs:{},raw:null,running:false,blocked:false};
const inp=k=>$('#i-'+k);
/* ---------- form ---------- */
const ARW={up:'<svg viewBox="0 0 10 10" aria-hidden="true" focusable="false"><path d="M5 2L9.5 8h-9z"/></svg>',dn:'<svg viewBox="0 0 10 10" aria-hidden="true" focusable="false"><path d="M5 8L.5 2h9z"/></svg>'};
const stepperHTML=(k,label,off)=>`<span class="stp"><button type="button" class="stp-b dn" id="sd-${k}" data-k="${k}" data-dir="-1" tabindex="-1" aria-label="Decrease ${label}"${off?' disabled':''}>${ARW.dn}</button><button type="button" class="stp-b up" id="su-${k}" data-k="${k}" data-dir="1" tabindex="-1" aria-label="Increase ${label}"${off?' disabled':''}>${ARW.up}</button></span>`;
function fieldHTML(k){const d=F[k];return `<div class="field${d.wide?' wide':''}" id="fl-${k}"><label for="i-${k}">${d.label}</label><div class="ctl" id="c-${k}"><input id="i-${k}" data-key="${k}" type="text" inputmode="decimal" spellcheck="false" value="${d.def}" aria-describedby="e-${k} h-${k}" aria-keyshortcuts="ArrowUp ArrowDown"><span class="u">${d.unit}</span>${stepperHTML(k,d.label)}</div><div class="err hidden" id="e-${k}"></div><div class="hint hidden" id="h-${k}"></div></div>`}
function buildForm(){
 $('#f-material').innerHTML=`<div class="field wide"><label for="preset">Material preset</label><div class="ctl"><select id="preset"><option value="fr4">Nominal FR-4</option><option value="ptfe">Low-loss PTFE-class</option><option value="custom">Custom Material</option></select></div></div>`+['er','tand','h','t','sigma'].map(fieldHTML).join('');
 $('#f-operating').innerHTML=['z','w','f0','theta','len','zref'].map(fieldHTML).join('')+`<div class="field wide"><label for="loss">Loss model</label><div class="ctl"><select id="loss"><option value="low">Practical low-loss · smooth copper</option><option value="ideal">Ideal lossless</option></select></div></div>`;
 $('#f-sweep').innerHTML=['fstart','fstop'].map(fieldHTML).join('')+`<div class="field wide"><label for="npts">Number of points</label><div class="ctl ro"><input id="npts" type="text" value="201" readonly aria-describedby="h-npts"><span class="u">points</span>${stepperHTML('npts','number of points (fixed)',true)}</div><div class="hint" id="h-npts">Fixed: 201 points.</div></div>`;
}
const isActive=k=>{const d=F[k];if(d.mode&&d.mode!==S.mode)return false;if(d.loss&&S.loss==='ideal')return false;return true};
/* raw object for the validation module: ACTIVE inputs only; empty -> key omitted; text that is not a plain number is forwarded as text (the module rejects it) */
function buildRaw(){
 const raw={mode:S.mode,loss_mode:S.loss==='ideal'?'ideal':'low_loss',sweep_points:201};
 KEYS.forEach(k=>{if(!isActive(k))return;const p=P.parseText(inp(k).value);if(p!==undefined)raw[F[k].vf]=p});
 return raw;
}
function validateAll(){
 const raw=buildRaw(),val=V.validateStudentInputs(raw),errs={};
 const hNum=typeof raw.h_mm==='number'&&isFinite(raw.h_mm)?raw.h_mm:undefined;
 val.issues.forEach(i=>{
  let k=BYVF[i.field];if(i.code==='sweep_start_not_below_stop'||i.code==='sweep_grid_not_resolvable')k='fstop';
  if(!k||errs[k])return;
  errs[k]=P.issueMessage(i,{h_mm:hNum,unit:F[k].unit});
 });
 S.errs=errs;S.raw=raw;
 KEYS.forEach(k=>{
  const act=isActive(k),bad=!!errs[k],c=$('#c-'+k);$('#fl-'+k).classList.toggle('hidden',!!(F[k].mode&&F[k].mode!==S.mode));const e=$('#e-'+k),h=$('#h-'+k);
  c.classList.toggle('bad',bad);c.classList.toggle('off',!act);inp(k).disabled=!act;inp(k).setAttribute('aria-invalid',bad?'true':'false');
  e.classList.toggle('hidden',!bad);e.textContent=bad?'Error: '+errs[k]:'';
  const off=!act&&F[k].loss;h.classList.toggle('hidden',!off);h.textContent=off?'Not used in ideal lossless mode.':'';
 });
 const n=Object.keys(errs).length,box=$('#errsum');
 box.classList.toggle('hidden',!n);
 box.innerHTML=n?`<strong>${n} input${n>1?'s need':' needs'} attention</strong><ul>${KEYS.filter(k=>errs[k]).map(k=>`<li>${esc(F[k].label)}: ${esc(errs[k])}</li>`).join('')}</ul>`:'';
 const run=$('#run');run.setAttribute('aria-disabled',n?'true':'false');
 $('#runhelp').textContent=n?`Run is unavailable until the highlighted input${n>1?'s are':' is'} corrected.`:'';
 if(!n)S.blocked=false;
 updateSteppers();
 return{errs,n,val,raw};
}
function syncPresetFromValues(){
 const m=['er','tand','h','t','sigma'].map(k=>inp(k).value.trim());let found='custom';
 for(const [name,p] of Object.entries(PRESETS)){if(['er','tand','h','t','sigma'].every((k,i)=>{const a=P.parseText(m[i]);return typeof a==='number'&&a===Number(p[k])}))found=name}
 S.preset=found;$('#preset').value=found;
}
function applyPreset(name){S.preset=name;if(name!=='custom')Object.entries(PRESETS[name]).forEach(([k,v])=>inp(k).value=v)}
/* ---------- snapshot / stale ---------- */
const snapshot=()=>JSON.stringify({m:S.mode,l:S.loss,v:KEYS.filter(isActive).map(k=>[k,inp(k).value.trim()])});
const isStale=()=>!!(S.outcome&&(S.outcome.kind==='cleared'||(S.outcome.kind==='run'&&S.outcome.snap!==snapshot())));
const fresh=()=>S.outcome&&S.outcome.kind==='run'&&!isStale()?S.outcome:null;
const okRun=()=>{const o=fresh();return o&&o.out.status==='ok'?o.out.result:null};
/* ---------- texts ---------- */
const LOSSREASONS={zero_thickness:'Conductor thickness is zero: Wheeler conductor loss is undefined (it is not zero).','t_over_h_below_0.005':'Conductor thickness is below 0.005 of the substrate height (t/h < 0.005).',narrow_thin_region:'The strip is both very narrow and very thin (W/h < 0.2 and t/h < 0.01).',t_below_5_skin_depths:'At this frequency the conductor is thinner than 5 skin depths (t < 5δ).',finite_recession_check_failed:'The finite-recession consistency check (1 %) failed for this geometry and frequency.'};
const FAILT={above_single_mode_limit:['warn','Unsupported frequency'],no_solution_in_domain:['warn','No design solution'],empty_search_domain:['warn','No design solution'],outside_geometry_domain:['warn','Unsupported geometry'],synthesized_length_out_of_range:['warn','Synthesized length out of range'],invalid_input:['err','Invalid input']};
const STATE_FALLBACK='The calculation could not be completed for these inputs. No numerical results are shown.';
const SECDEF=[['eeff','Effective permittivity εeff'],['theta','Electrical length'],['vp','Phase velocity'],['tau','Propagation phase delay'],['ac','Conductor attenuation'],['ad','Dielectric attenuation'],['atm','Total attenuation per unit length'],['atl','Total line attenuation (whole line)']];
const finite=x=>typeof x==='number'&&isFinite(x);
const lossAvail=a=>a&&a.loss_status!=='conductor_loss_unavailable';
function sweepStats(R){
 const sw=R.sweep||[];let unsup=0,unav=0;
 sw.forEach(p=>{if(p.status!=='ok')unsup++;else if(p.loss_status==='conductor_loss_unavailable')unav++});
 return{n:sw.length,unsup,unav};
}
/* ---------- geometry (Phase 5.2): every drawing decision lives in MicrostripGeometry (pure module); this block only gathers the source and displays it ---------- */
const G=window.MicrostripGeometry,EFm=window.MicrostripEField,HFm=window.MicrostripHField;let GEO={},EF={kind:'none'};
const NEUTRAL_NOTE={design_before_run:'W and L are design outputs: they are calculated after Run Simulation.',run_not_supported:'No verified geometry for this configuration; see the message below.',entered_invalid:'Correct the highlighted inputs to preview the geometry.',entered_unsupported:'The entered geometry is outside the supported model range (check W/h, t/h and t/W); it is not drawn as verified geometry.',not_drawable:'The geometry could not be drawn for these values.'};
function geoSource(){
 const o=fresh(),run=o?{status:o.out.status,geometry:o.out.result&&o.out.result.geometry}:null;
 let entered=null;
 if(!run&&S.mode==='analysis'){const v=S.raw?V.validateStudentInputs(S.raw):null;entered=G.previewGate('analysis',v&&v.status==='ok'?v.engine:null,E.policy.POLICY)}
 return G.selectSource({mode:S.mode,run,entered});
}
function dimsText(src){
 const R=okRun(),g=R?R.geometry:null;
 const inTxt=k=>(S.errs[k]||!isActive(k))?null:esc(inp(k).value.trim());
 let W,L,h,t,er,tag='';
 if(g&&src.kind==='result'){W=`${(g.W*1e3).toFixed(3)} mm`;L=`${(g.L*1e3).toFixed(3)} mm`;h=`${P.sig(g.h*1e3,6)} mm`;t=`${P.sig(g.t*1e6,6)} µm`;er=P.sig(g.er,6);tag='<span class="pill">CALCULATED</span>'}
 else{
  if(S.mode==='analysis'){const w=inTxt('w'),l=inTxt('len');W=w?`${w} mm`:NA;L=l?`${l} mm`:NA}
  else{W='design output, not yet calculated';L='design output, not yet calculated'}
  const hh=inTxt('h'),tt=inTxt('t'),ee=inTxt('er');h=hh?hh+' mm':NA;t=tt?tt+' µm':NA;er=ee||NA;
  if(src.kind==='entered')tag='<span class="pill">INPUT PREVIEW</span>';
 }
 return `${tag}<span><b>W</b> = ${W}</span><span><b>L</b> = ${L}</span><span><b>h</b> = ${h}</span><span><b>t</b> = ${t}</span><span><b>εᵣ</b> = ${er}</span>`;
}
function renderGeo(){
 const d=$('#drawing'),src=geoSource(),cw=d.clientWidth>0?d.clientWidth-14:700,r=G.render(S.geo,src,{cssWidth:cw});
 d.innerHTML=r.svg;d.setAttribute('aria-labelledby','tab-geo-'+S.geo);
 $('#geocap').innerHTML=dimsText(src);
 const note=src.kind==='neutral'?[NEUTRAL_NOTE[src.reason]||''].concat(r.disclosures):src.kind==='entered'?['Input preview: drawn from the entered values; not calculated or verified until you run the simulation.'].concat(r.disclosures):r.disclosures;
 $('#geonote').textContent=note.filter(Boolean).join(' ');
 $('#geostate').textContent=src.kind==='result'?'Calculated geometry':src.kind==='entered'?'Input preview · not calculated':'Illustrative schematic';
 GEO={kind:src.kind,reason:src.reason,view:S.geo,params:r.params,kappa:r.kappa,disclosures:r.disclosures,note:note.filter(Boolean)};
}
/* ---------- status banner ---------- */
function failureInfo(out){
 const r=out.result||{},d=r.design||r.at_f0||r,st=out.status,ft=FAILT[st]||['warn','Calculation not possible'];
 let text=out.student_message||STATE_FALLBACK,extra='';
 if(st==='no_solution_in_domain'||st==='empty_search_domain'){
  const a=d.z_at_u_lo,b=d.z_at_u_hi;
  if(finite(a)&&finite(b))extra=` At this frequency the reachable characteristic impedance for this substrate lies between ${P.fixed(Math.min(a,b),2)} Ω and ${P.fixed(Math.max(a,b),2)} Ω.`;
 }
 const det=(r.issues||[]).slice(0,2).map(i=>i&&i.message?String(i.message):'').filter(Boolean).join(' ');
 return{tone:ft[0],title:ft[1],text:text+extra,code:st,detail:det};
}
function statusInfo(){
 const o=S.outcome;
 if(!o)return{chip:'No results yet',cc:'',rs:'Awaiting simulation',tone:'idle',title:'Ready to run',text:'Set the inputs, then click Run Simulation. The geometry above is illustrative; no numerical results exist yet.'};
 if(isStale())return{chip:'Results cleared',cc:'stale',rs:'<span class="pill stale">Inputs changed</span>',tone:'stale',title:'Results cleared',text:'Inputs changed. Run Simulation to update the results.'};
 const out=o.out;
 if(out.status!=='ok'){const f=failureInfo(out);return{chip:f.title,cc:'err',rs:'<span class="pill stale">No results</span>',tone:f.tone,title:f.title,text:f.text,code:f.code,detail:f.detail}}
 const R=out.result,a=R.at_f0,ss=sweepStats(R),ideal=S.loss==='ideal'||a.loss_status==='ideal_lossless';
 let title='Simulation complete',text='',tone='info',list=null;
 if(ideal)text='Ideal lossless mode: attenuation is zero by definition, so |S11|² + |S21|² = 1. This is an idealisation, not a prediction for a practical line.';
 else if(a.loss_status==='conductor_loss_unavailable'){title='Conductor loss unavailable';tone='warn';text='Impedance, effective permittivity and wavelength remain valid. Conductor attenuation, total attenuation and the practical S-parameters cannot be given for this case and are not shown as zero. Reason: '+(LOSSREASONS[a.loss_reason]||'the conductor-loss validity conditions are not met.')}
 else text='Practical low-loss calculation (smooth copper) for the current inputs.';
 if(ss.unsup||ss.unav)text+=` Partial frequency-sweep coverage: ${ss.unsup} of ${ss.n} sweep points are unsupported${ss.unav?` and ${ss.unav} have conductor loss unavailable`:''}. They appear as gaps and are never interpolated.`;
 return{chip:'Calculated',cc:'ok',rs:'<span class="pill">Calculated · current inputs</span>',tone,title,text,list};
}
function renderBanner(){
 const s=statusInfo(),b=$('#banner');
 b.className='banner '+s.tone;
 b.innerHTML=`<strong>${esc(s.title)}</strong>${esc(s.text)}${s.detail?` <span class="small">${esc(s.detail)}</span>`:''}${s.code?` <code>${esc(s.code)}</code>`:''}`;
 const ch=$('#stateChip');ch.textContent=s.chip;ch.className='chip '+s.cc;
 $('#resultstate').innerHTML=s.rs;
 $('.right').classList.toggle('stale-on',isStale());
}
/* ---------- result cards ---------- */
function attText(x,unit,a){ // attenuation value or Unavailable; zero is a legitimate result only in ideal mode
 if(!finite(x))return{v:UNAV,na:true,s:'not zero · see reason'};
 return{v:`${P.sig(x,5)} ${unit}`,s:a&&a.loss_status==='ideal_lossless'?'ideal lossless · zero by definition':''};
}
function cardModel(){
 const R=okRun(),des=S.mode==='design',th=!S.errs.theta&&isActive('theta')?inp('theta').value.trim():null,f0=!S.errs.f0?inp('f0').value.trim():null;
 if(!R){
  return{P:[{k:'Strip width W',tag:des?'Calculated':'Input',v:NA,u:'mm',sub:des?'Synthesized width':'Input strip width'},{k:'Physical length L',tag:des?'Calculated':'Input',v:NA,u:'mm',sub:des?(th&&f0?`For ${esc(th)}° at ${esc(f0)} GHz`:'For the target electrical length'):'Input physical length'},{k:'Characteristic Z₀',tag:'Calculated',v:NA,u:'Ω',sub:'At operating frequency'},{k:'Guided wavelength λg',tag:'Calculated',v:NA,u:'mm',sub:`εeff = ${NA}`}],Sx:Object.fromEntries(SECDEF.map(([k])=>[k,{v:NA}])),hasData:false};
 }
 const a=R.at_f0,g=R.geometry,d=a.derived||{};
 const Pm=[
  {k:'Strip width W',tag:des?'Calculated':'Input',v:(g.W*1e3).toFixed(3),u:'mm',sub:des?'Synthesized width':'Input strip width'},
  {k:'Physical length L',tag:des?'Calculated':'Input',v:(g.L*1e3).toFixed(3),u:'mm',sub:des?(th&&f0?`For ${esc(th)}° at ${esc(f0)} GHz`:'For the target electrical length'):'Input physical length'},
  {k:'Characteristic Z₀',tag:'Calculated',v:P.fixed(a.Z0,2),u:'Ω',sub:'At operating frequency'},
  {k:'Guided wavelength λg',tag:'Calculated',v:(a.lam_g*1e3).toFixed(3),u:'mm',sub:`εeff = ${P.fixed(a.eeff,4)}`}
 ];
 const Sx={
  eeff:{v:P.fixed(a.eeff,4),s:'at operating frequency'},
  theta:{v:`${P.fixed(a.theta_deg,2)}°`,s:des?'calculated (equals the target)':'calculated'},
  vp:{v:`${P.fixed(d.vp/1e8,4)} ×10⁸ m/s`},
  tau:{v:`${P.fixed(d.tau*1e12,2)} ps`,s:'propagation phase delay'},
  ac:attText(d.alpha_c_dB_m,'dB/m',a),ad:attText(d.alpha_d_dB_m,'dB/m',a),
  atm:attText(d.alpha_dB_m,'dB/m',a),atl:Object.assign(attText(d.line_loss_dB,'dB',a),{s:finite(d.line_loss_dB)?(a.loss_status==='ideal_lossless'?'ideal lossless · zero by definition':'attenuation across the complete line'):'not zero · see reason'})
 };
 return{P:Pm,Sx,hasData:true};
}
function renderCards(){
 const m=cardModel();
 $('#metrics').innerHTML=m.P.map(c=>`<div class="metric${c.tag==='Input'?' in':''}"><div class="k">${c.k}</div><span class="tag">${c.tag}</span><div class="v${c.v===NA?' na':''}">${c.v===NA?NA:`${c.v} <small>${c.u}</small>`}</div><div class="sub">${c.sub}</div></div>`).join('');
 $('#secgrid').innerHTML=SECDEF.map(([k,l])=>{const x=m.Sx[k];return `<div class="secitem"><div class="k">${l}</div><div class="v${x.na?' unav':x.v===NA?' na':''}">${x.v}</div><div class="s">${x.s||'&nbsp;'}</div></div>`}).join('');
 if(m.hasData)$('#secdet').open=true;
}
/* ---------- sweep data (all from the engine's per-point results; gaps are null) ---------- */
function sweepData(R){
 const sw=R.sweep,NPDB=E.constants.NP_TO_DB;
 const D={f:sw.map(p=>p.f/1e9),Z0:[],eeff:[],ac:[],ad:[],at:[],s11dB:[],s21dB:[],s11ph:[],s21ph:[],s11:[],s21:[],status:sw.map(p=>p.status),lossAv:[]};
 sw.forEach(p=>{
  const ok=p.status==='ok',la=ok&&p.loss_status!=='conductor_loss_unavailable';
  D.Z0.push(ok?p.Z0:null);D.eeff.push(ok?p.eeff:null);
  D.ac.push(la&&finite(p.alpha_c)?p.alpha_c*NPDB:null);D.ad.push(la&&finite(p.alpha_d)?p.alpha_d*NPDB:null);D.at.push(la&&finite(p.alpha)?p.alpha*NPDB:null);
  D.lossAv.push(la);
  const sp=la&&p.S_loss?p.S_loss:null,i1=sp?P.sInfo(sp[0]):{available:false},i2=sp?P.sInfo(sp[1]):{available:false};
  D.s11.push(i1);D.s21.push(i2);
  D.s11dB.push(i1.available?i1.plotDB:null);D.s21dB.push(i2.available?i2.plotDB:null);
  D.s11ph.push(i1.available?i1.phase:null);D.s21ph.push(i2.available?i2.phase:null);
 });
 D.s21phU=P.unwrapSegments(D.s21ph);
 return D;
}
/* ---------- charts ---------- */
const PL=54,PR=14,PT=20,PB=36;
/* I03 final: label geometry from MEASURED text widths (canvas measureText with the page font), not character counts or fixed thresholds */
const MCTX=document.createElement('canvas').getContext('2d');
function tw(t,size,bold){MCTX.font=(bold?'700 ':'')+size+'px '+(getComputedStyle(document.body).fontFamily||'sans-serif');return MCTX.measureText(String(t)).width}
const SAFE=1.5;   // px safety margin added to every measured width
const fsFit=(t,size,maxW)=>{const w=tw(t,size)+SAFE;return w<=maxW?size:Math.max(8,Math.floor(size*maxW/w*10)/10)};   // shrink an annotation only when it would not fit
function chart(o){
 const W=o.W,H=o.H,fmin=o.f[0],fmax=o.f[o.f.length-1];let lo=o.min,hi=o.max,ticks=o.ticks;
 const all=[];o.series.forEach(s=>s.v.forEach(x=>{if(finite(x))all.push(x)}));
 if(!all.length)return `<div class="plotwrap"><div class="plothead"><strong>${o.title}</strong><span class="small">${o.sub||''}</span></div><div class="empty" style="min-height:90px"><div><strong>No available points</strong><p>${o.emptyText||'No values are available for this view at the current inputs.'}</p></div></div></div>`;
 let constNote=false;
 if(lo==null){const a=Math.min(...all),b=Math.max(...all);constNote=(b-a)<=1e-9*Math.max(Math.abs(a),Math.abs(b));const pad=constNote?(Math.abs(a)*0.01||1):((b-a)*0.08||1),ax=P.axis(a-pad,b+pad);lo=ax.lo;hi=ax.hi;ticks=ax.t}
 const yl=P.tickLabels(ticks);
 const pl=Math.max(PL,Math.ceil(Math.max(...yl.labels.map(l=>tw(l,11)))+SAFE+8));   // left margin grows only when the Y labels need it (default charts keep PL=54)
 const X=f=>pl+(f-fmin)/((fmax-fmin)||1)*(W-pl-PR),Y=v=>PT+(hi-Math.min(hi,Math.max(lo,v)))/(hi-lo)*(H-PT-PB);
 let g='';
 ticks.forEach((v,ti)=>{const y=Y(v);g+=`<line x1="${pl}" y1="${y.toFixed(1)}" x2="${W-PR}" y2="${y.toFixed(1)}" stroke="#e3eaf0"/><text x="${pl-6}" y="${(y+4).toFixed(1)}" text-anchor="end" font-size="11" fill="#4a6072">${yl.labels[ti]}</text>`});
 const fa=P.axis(fmin,fmax),ftol=1e-6*(fmax-fmin),ft0=fa.t.filter(v=>v>=fmin-ftol&&v<=fmax+ftol),ft1=ft0.length>=2?ft0:[fmin,fmax],xl1=P.tickLabels(ft1),need=Math.max(...xl1.labels.map(l=>tw(l,11)))+SAFE+10,stride=Math.max(1,Math.ceil(need*ft1.length/(W-pl-PR))),ft=stride>1?ft1.filter((_,i)=>i%stride===0):ft1,xl=stride>1?P.tickLabels(ft):xl1;   // I03: thin the X labels instead of letting them overlap (no-op when they fit, e.g. all default plots)
 ft.forEach((f,fi)=>{const x=X(f);g+=`<line x1="${x.toFixed(1)}" y1="${PT}" x2="${x.toFixed(1)}" y2="${H-PB}" stroke="#edf1f5"/><text x="${x.toFixed(1)}" y="${H-PB+15}" text-anchor="${(()=>{const w=tw(xl.labels[fi],11)+SAFE;return x-w/2<2?'start':x+w/2>W-2?'end':'middle'})()}" font-size="11" fill="#4a6072">${xl.labels[fi]}</text>`});
 let floorLine='';
 if(o.floor!=null&&all.some(v=>v<=o.floor)){const y=Y(o.floor);floorLine=`<line x1="${pl}" y1="${y.toFixed(1)}" x2="${W-PR}" y2="${y.toFixed(1)}" stroke="#8a97a3" stroke-dasharray="2 3"/><text x="${W-PR-3}" y="${(y-4).toFixed(1)}" text-anchor="end" font-size="10.5" fill="#6a7b89">${MINUS}200 dB display floor</text>`}
 let nseg=0;
 const annot=`${o.unit}${yl.offset?` · offsets from ${yl.offset}`:''}${constNote?' · constant within display resolution':''}`,title=`Frequency (GHz)${xl.offset?` · offsets from ${xl.offset} GHz`:''}`,tfs=fsFit(title,11,W-8),tww=tw(title,tfs)+SAFE,titleX=Math.min(Math.max(xl.offset?W/2:(pl+W-PR)/2,tww/2+2),W-tww/2-2);
 // G01: reserve one label row for the entire sweep if a long label could
 // straddle the line. Extend the viewBox above the plot, leaving X and Y intact.
 const labelRow=o.markerWidth+7>(W-pl-PR)/2 || xl.offset || yl.offset ? 19 : 0;
 const paths=o.series.map(s=>{const pd=P.pathData(s.v,i=>X(o.f[i]),Y,s.brk);nseg+=pd.nSegments;return `<path d="${pd.d}" fill="none" stroke="${s.c}" stroke-width="2" stroke-linejoin="round"${s.dash?` stroke-dasharray="${s.dash}"`:''} data-segments="${pd.nSegments}"/>`+pd.dots.map(p=>`<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="2.6" fill="${s.c}"/>`).join('')}).join('');
 return `<div class="plotwrap"><div class="plothead"><strong>${o.title}</strong><span class="small">${o.sub||''}</span></div><div class="plot"><svg viewBox="0 ${-labelRow} ${W} ${H+labelRow}" width="100%" role="img" aria-label="${o.aria}" data-fmin="${fmin}" data-fmax="${fmax}" data-pl="${pl}"><text x="4" y="11" font-size="${fsFit(annot,11,W-8)}" fill="#4a6072">${annot}</text>${g}${floorLine}<line x1="${pl}" y1="${H-PB}" x2="${W-PR}" y2="${H-PB}" stroke="#8da3b4"/>${paths}<line class="mk" x1="0" x2="0" y1="${PT}" y2="${H-PB}" stroke="#b3261e" stroke-width="1.5" stroke-dasharray="4 3"/><text class="mkl" x="0" y="${labelRow?-5:PT+10}" font-size="11" font-weight="700" fill="#b3261e"></text><text x="${titleX}" y="${H-4}" text-anchor="middle" font-size="${fsFit(title,11,W-8)}" fill="#4a6072">${title}</text></svg></div><div class="chartlegend">${o.series.map(s=>`<span><i class="line" style="border-color:${s.c};${s.dash?'border-top-style:dashed':''}"></i>${s.n}</span>`).join('')}</div></div>`;
}
let FSTEP=0,SD=null,CD=null;
const fmtGHz=f=>P.fmtF(f,FSTEP);
function markerF(R){return S.marker==='f0'?R.at_f0.f/1e9:SD.f[S.marker]}
function sRow(info,k){return `<div><div class="k">${k}</div><div class="v">${esc(P.dBText(info))}</div></div>`}
function updateMarker(){
 const R=okRun();if(!R||!SD)return;
 const f=markerF(R),ex=S.marker==='f0',fmin=SD.f[0],fmax=SD.f[SD.f.length-1],inside=f>=fmin&&f<=fmax;
 $$('#plots svg').forEach(sv=>{const w=sv.viewBox.baseVal.width,l=$('.mk',sv),t=$('.mkl',sv);
  if(!inside){l.setAttribute('visibility','hidden');t.textContent='';return}
  l.removeAttribute('visibility');const pl=Number(sv.dataset.pl)||PL,x=pl+(f-fmin)/((fmax-fmin)||1)*(w-pl-PR);l.setAttribute('x1',x);l.setAttribute('x2',x);
  const txt=fmtGHz(f)+' GHz',mw=tw(txt,11,true)+SAFE,right=w-PR-1,left=pl+1;
  let anc=x>w-80?'end':'start',tx;
  if(sv.viewBox.baseVal.y<0){
   // The marker stays at its true frequency even when the label reaches an edge.
   anc='start';tx=Math.max(left,Math.min(x-mw/2,right-mw));
  }else{
   if(x+5+mw>right)anc='end';
   else if(x-5-mw<left)anc='start';
   tx=x+(anc==='end'?-5:5);
  }
  t.setAttribute('x',tx);t.setAttribute('text-anchor',anc);t.textContent=txt});
 if(!$('#ro'))return;
 const a=R.at_f0,i=ex?null:S.marker,p=ex?null:R.sweep[i];
 const R_=(k,v,cls)=>`<div><div class="k">${k}</div><div class="v${cls?' '+cls:''}">${v}</div></div>`;
 let h=R_(ex?'Operating frequency (exact, evaluated separately)':'Sweep frequency',`${fmtGHz(f)} GHz`);
 if(ex&&!inside)h+=R_('Note','outside the sweep interval; no sweep point is used for this result');
 const okp=ex?true:p.status==='ok',lossOk=ex?lossAvail(a):(okp&&p.loss_status!=='conductor_loss_unavailable');
 const src=ex?a:p;
 if(!okp){h+=R_('Status','Unsupported at this frequency · no values')}
 else if(S.view==='s'){
  const sp=lossOk&&src.S_loss?src.S_loss:null,i1=sp?P.sInfo(sp[0]):{available:false},i2=sp?P.sInfo(sp[1]):{available:false};
  h+=sRow(i1,'|S11|')+sRow(i2,'|S21|')+R_('∠S21',esc(P.phaseText(i2)))+R_('∠S11',esc(P.phaseText(i1)));
  if(!sp)h+=R_('Practical S-parameters','Unavailable (conductor loss unavailable)','unav');
 }else{
  const NPDB=E.constants.NP_TO_DB,aa=x=>finite(x)&&lossOk?`${P.sig(x*NPDB,5)} dB/m`:UNAV;
  h+=R_('Z₀',`${P.fixed(src.Z0,3)} Ω`)+R_('εeff',P.fixed(src.eeff,4))+R_('Conductor',aa(src.alpha_c))+R_('Dielectric',aa(src.alpha_d))+R_('Total',aa(src.alpha));
 }
 $('#ro').innerHTML=h;
 const sl=$('#mk');if(sl){sl.value=ex?Math.max(0,Math.min(SD.f.length-1,Math.round((f-fmin)/((fmax-fmin)||1)*(SD.f.length-1)))):S.marker;sl.setAttribute('aria-valuetext',(ex?'operating frequency ':'sweep frequency ')+fmtGHz(f)+' GHz')}
}
function drawPlots(){
 const R=okRun(),box=$('#plots');if(!R||!box)return;
 const D=SD,W=Math.max(300,Math.floor($('#result').clientWidth)),H=W<520?200:230,B='#1768b4',A='#b36b00',G='#247958',K='#24445e',z=R.at_f0.Z0;
 const zr=S.raw&&S.raw.zref,aria=t=>`${t}, calculated for the current inputs`,f=D.f;
 // Measure once per redraw, including the independently evaluated frequency.
 const longest=[...f,R.at_f0.f/1e9].map(fmtGHz).reduce((a,b)=>a.length>=b.length?a:b);
 const markerWidth=tw(longest+' GHz',11,true)+SAFE;
 const noS='Practical S-parameters are unavailable for every point of this sweep (conductor loss unavailable or unsupported frequencies).';
 if(S.view==='s'){
  box.innerHTML=chart({W,H,f,markerWidth,title:'S-parameter magnitude',sub:`Zref = ${esc(String(zr))} Ω · 201 points`,unit:'dB',min:P.FLOOR_DB,max:0,ticks:[-200,-160,-120,-80,-40,0],floor:P.FLOOR_DB,aria:aria('S11 and S21 magnitude versus frequency'),emptyText:noS,series:[{n:'|S11| reflection',c:B,v:D.s11dB},{n:'|S21| transmission',c:A,v:D.s21dB,dash:'7 4'}]})
  +chart({W,H,f,markerWidth,title:'S-parameter phase',sub:'S21 unwrapped (per available segment) · S11 wrapped · undefined where |S| < 1e-12',unit:'degrees',aria:aria('S11 and S21 phase versus frequency'),emptyText:noS,series:[{n:'∠S11',c:B,v:D.s11ph,brk:1},{n:'∠S21',c:A,v:D.s21phU,dash:'7 4'}]})
  +chart({W,H,f,markerWidth,title:'|S21| detail',sub:'independent vertical scale (autoscaled) · same data',unit:'dB',aria:aria('S21 magnitude detail with independent vertical scale versus frequency'),emptyText:noS,series:[{n:'|S21| transmission (detail)',c:A,v:D.s21dB}]})
  +`<p class="floornote">Values below ${MINUS}200 dB (including exact zero) are drawn at the ${MINUS}200 dB display floor; the underlying data are not changed. Gaps are unsupported frequencies or points with conductor loss unavailable; they are never interpolated.</p>`;
 }else{
  box.innerHTML=chart({W,H,f,markerWidth,title:'Characteristic impedance Z₀(f)',sub:'Dispersive, real-Z₀ model',unit:'Ω',aria:aria('Characteristic impedance versus frequency'),series:[{n:'Z₀',c:B,v:D.Z0}]})
  +chart({W,H,f,markerWidth,title:'Effective permittivity εeff(f)',sub:'Kirschning–Jansen dispersion',unit:'εeff',aria:aria('Effective permittivity versus frequency'),series:[{n:'εeff',c:G,v:D.eeff}]})
  +chart({W,H,f,markerWidth,title:'Attenuation',sub:'conductor + dielectric = total',unit:'dB/m',aria:aria('Conductor, dielectric and total attenuation versus frequency'),emptyText:'Attenuation is unavailable for every point of this sweep (conductor loss unavailable or unsupported frequencies).',series:[{n:'Conductor',c:B,v:D.ac},{n:'Dielectric',c:A,v:D.ad,dash:'7 4'},{n:'Total',c:K,v:D.at,dash:'2 3'}]})
  +`<p class="floornote">Gaps are unsupported frequencies or points with conductor loss unavailable; they are never interpolated.</p>`;
 }
 updateMarker();
}
/* ---------- results tab content ---------- */
const ICON='<svg width="34" height="28" viewBox="0 0 34 28" fill="none" stroke="#7d97ab" stroke-width="1.5" aria-hidden="true"><path d="M3 2v23h29M7 18l7-7 6 4 10-10"/></svg>';
function emptyFor(){
 const o=S.outcome;
 if(isStale())return `<div class="empty"><div>${ICON}<strong>Results cleared</strong><p>Inputs changed. Run Simulation to update the results.</p></div></div>`;
 if(!o)return `<div class="empty"><div>${ICON}<strong>Ready when you are</strong><p>Set the inputs and click <b>Run Simulation</b> to view results for the current inputs.</p></div></div>`;
 const f=failureInfo(o.out);
 return `<div class="empty"><div>${ICON}<strong>${esc(f.title)}</strong><p>No curves are shown for this case.</p></div></div>`;
}
const sg=(x,n)=>String(Number(Number(x).toPrecision(n||5)));
function efModel(){const o=fresh();if(!o)return null;const g=o.out&&o.out.result&&o.out.result.geometry;return g?{u:g.W/g.h,tau:g.t/g.h,er:g.er}:null}
function efLegend(m){
 const sw=(c)=>`<span class="sw" style="background:${c}"></span>`;
 return `<ul class="eflegend" aria-label="Key">`+
  `<li>${sw('var(--air,#f2f7fb)')}Air (εr = 1)</li><li>${sw('var(--sub)')}Dielectric substrate, εr = ${sg(m.er,6)}</li><li>${sw('var(--strip)')}Copper strip (+)</li><li>${sw('var(--gnd)')}Ground plane (−)</li>`+
  `<li><svg width="30" height="12" viewBox="0 0 30 12" aria-hidden="true"><path d="M1 6H21" stroke="#c0392b" stroke-width="1.7" stroke-linecap="round"/><path d="M29 6L20 2.2V9.8Z" fill="#c0392b"/></svg>E direction (strip → ground)</li></ul>`;
}
function drawEField(){
 const host=$('#efdraw');if(!host)return;
 const m=efModel();if(!m)return;
 const cw=host.clientWidth>0?host.clientWidth-14:700,r=EFm.render(m,{cssWidth:cw});
 host.innerHTML=r.svg;
 const nf=$('#efdisc');if(nf)nf.textContent=r.disclosures.join(' ');
 EF={kind:'field',reason:EFm.fieldState(G.fieldAvailability(fresh())).reason,params:r.params,kappa:r.kappa,disclosures:r.disclosures,model:m,lineCount:r.params.lines};
}
function efPanel(){
 const st=EFm.fieldState(G.fieldAvailability(fresh()));
 if(st.kind!=='field'){EF={kind:st.kind,reason:st.reason};return `<div class="empty"><div>${ICON}<strong>${esc(st.title)}</strong><p>${esc(st.text)}</p></div></div>`}
 const m=efModel(),T=EFm.TEXT;
 return `<div class="efwrap"><div class="efcap"><span class="pill">CALCULATED GEOMETRY</span><span><b>W/h</b> = ${sg(m.u,5)}</span><span><b>εᵣ</b> = ${sg(m.er,6)}</span><span><b>t/h</b> = ${sg(m.tau,3)}</span></div>`+
  `<div class="geo-card" id="efdraw"></div>${efLegend(m)}`+
  `<p class="efnote" id="efexpl">${esc(T.explanation)}</p><p class="efnote" id="efpol">${esc(T.polarity)}</p><p class="efnote" id="efspacing">${esc(T.spacing)} <span id="efwindow">${esc(T.window)}</span></p><p class="efnote" id="efdisc"></p>`+
  `<p class="efdisc" id="efdisclaimer" role="note">${esc(T.disclaimer)}</p></div>`;
}
function hfLegend(){
 const sw=(c)=>`<span class="sw" style="background:${c}"></span>`,ink='#27465a';
 return `<ul class="eflegend" aria-label="Key">`+
  `<li>${sw('var(--air,#f2f7fb)')}Air (εr = 1)</li><li>${sw('var(--sub)')}Dielectric substrate</li><li>${sw('var(--strip)')}Copper strip (+)</li><li>${sw('var(--gnd)')}Ground plane (−)</li>`+
  `<li><svg width="30" height="12" viewBox="0 0 30 12" aria-hidden="true"><path d="M1 6H21" stroke="#1f5fa8" stroke-width="1.7" stroke-linecap="round"/><path d="M29 6L20 2.2V9.8Z" fill="#1f5fa8"/></svg>H direction</li>`+
  `<li><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.5" fill="none" stroke="${ink}" stroke-width="1.3"/><circle cx="8" cy="8" r="1.9" fill="${ink}"/></svg>Strip current +z (out of the page)</li>`+
  `<li><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.5" fill="none" stroke="${ink}" stroke-width="1.3"/><path d="M4.6 4.6L11.4 11.4M4.6 11.4L11.4 4.6" stroke="${ink}" stroke-width="1.4" stroke-linecap="round"/></svg>Ground return current −z (into the page; illustrative indicator)</li></ul>`;
}
function drawHField(){
 const host=$('#hfdraw');if(!host)return;
 const m=efModel();if(!m)return;
 const cw=host.clientWidth>0?host.clientWidth-14:700,r=HFm.render(m,{cssWidth:cw});
 host.innerHTML=r.svg;
 const nf=$('#hfdisc');if(nf)nf.textContent=r.disclosures.join(' ');
 EF={kind:'magnetic_field',reason:HFm.fieldState(G.fieldAvailability(fresh())).reason,params:r.params,kappa:r.kappa,disclosures:r.disclosures,model:m,pathCount:r.params.paths};
}
function hfPanel(){
 const st=HFm.fieldState(G.fieldAvailability(fresh()));
 if(st.kind!=='field'){EF={kind:st.kind,reason:st.reason};return `<div class="empty"><div>${ICON}<strong>${esc(st.title)}</strong><p>${esc(st.text)}</p></div></div>`}
 const m=efModel(),T=HFm.TEXT;
 return `<div class="efwrap"><div class="efcap"><span class="pill">CALCULATED GEOMETRY</span><span><b>W/h</b> = ${sg(m.u,5)}</span><span><b>εᵣ</b> = ${sg(m.er,6)}</span><span><b>t/h</b> = ${sg(m.tau,3)}</span></div>`+
  `<div class="geo-card" id="hfdraw"></div>${hfLegend()}<div class="triad" id="hftriad">${HFm.triad({kappa:1})}</div>`+
  `<p class="efnote" id="hfexpl">${esc(T.explanation)}</p><p class="efnote" id="hfpol">${esc(T.polarity)}</p><p class="efnote" id="hfret">${esc(T.returnNote)}</p><p class="efnote" id="hfmodel">${esc(T.model)}</p><p class="efnote" id="hfspacing">${esc(T.spacing)} <span id="hfwindow">${esc(T.window)}</span></p><p class="efnote" id="hfdisc"></p>`+
  `<p class="efdisc" id="hfdisclaimer" role="note">${esc(T.disclaimer)}</p></div>`;
}
function renderField(r){
 const Ef=S.fview==='E';
 r.innerHTML=`<div class="subnav inner" role="tablist" aria-label="Field views" id="ftabs"><button type="button" role="tab" id="tab-fE" aria-selected="${Ef}" aria-controls="fpanel" tabindex="${Ef?0:-1}" data-f="E" class="${Ef?'active':''}">Electric field</button><button type="button" role="tab" id="tab-fH" aria-selected="${!Ef}" aria-controls="fpanel" tabindex="${Ef?-1:0}" data-f="H" class="${Ef?'':'active'}">Magnetic field</button></div>
 <div id="fpanel" role="tabpanel" aria-labelledby="tab-f${S.fview}">${Ef?efPanel():hfPanel()}</div>`;
 if(Ef&&EFm.fieldState(G.fieldAvailability(fresh())).kind==='field')drawEField();
 if(!Ef&&HFm.fieldState(G.fieldAvailability(fresh())).kind==='field')drawHField();
 const tabs=$$('#ftabs [role=tab]');tablist($('#ftabs'),tabs,b=>{S.fview=b.dataset.f;renderField($('#result'));$('#tab-f'+S.fview).focus()});
 tabs.forEach(b=>b.onclick=()=>{S.fview=b.dataset.f;renderField($('#result'));$('#tab-f'+S.fview).focus()});
}
function renderCircuit(r){
 const R=okRun(),a=R?R.at_f0:null,q=a?a.rlgc:null;
 const val=(x,scale,fn)=>{if(!q)return NA;if(!finite(x))return UNAV;return fn(x*scale)};
 const Rv=val(q&&q.R,1,x=>x===0?'0':P.sig(x,5)),Lv=val(q&&q.L,1e9,x=>P.sig(x,5)),Gv=val(q&&q.G,1e3,x=>x===0?'0':P.sig(x,5)),Cv=val(q&&q.C,1e12,x=>P.sig(x,5));
 const cls=v=>v===UNAV?' class="unav"':'';
 r.innerHTML=`<div class="plothead"><strong>Distributed RLGC equivalent</strong><span class="small">Approximate low-loss model · single frequency${a?` · ${fmtGHz(a.f/1e9)} GHz`:''}</span></div>
 <figure class="circuit"><svg viewBox="0 -14 560 154" width="100%" role="img" aria-label="Schematic of one infinitesimal transmission-line section with series R prime and L prime and shunt C prime and G prime" stroke="#385b77" stroke-width="2" fill="none">
 <path d="M20 40H70l6-14 12 28 12-28 12 28 12-28 6 14H150M150 40c0-14 14-14 14 0s14 14 14 0 14-14 14 0 14 14 14 0H320M320 40H480M320 40V68M304 68H336M304 80H336M320 80V130M420 40V58l-9 7 18 10-18 10 18 10-9 7V130M20 130H540M480 40H540"/>
 <g stroke="none" fill="#24445e" font-size="17"><text x="106" y="16" text-anchor="middle">R′</text><text x="178" y="16" text-anchor="middle">L′</text><text x="345" y="80">C′</text><text x="440" y="90">G′</text></g></svg><figcaption>One infinitesimal line section</figcaption></figure>
 <table class="rlgc" aria-label="Per-unit-length values"><thead><tr><th>Element</th><th>Value</th><th>Unit</th></tr></thead><tbody><tr><td>R′ (conductor)</td><td${cls(Rv)}>${Rv}</td><td>Ω/m</td></tr><tr><td>L′</td><td${cls(Lv)}>${Lv}</td><td>nH/m</td></tr><tr><td>G′ (dielectric)</td><td${cls(Gv)}>${Gv}</td><td>mS/m</td></tr><tr><td>C′</td><td${cls(Cv)}>${Cv}</td><td>pF/m</td></tr></tbody></table>
 <div class="note">${a?'':'Values appear after a successful simulation. '}Approximate low-loss, single-frequency representation at the operating frequency: R′ = 2αcZ₀, G′ = 2αd/Z₀, L′ = Z₀√εeff/c, C′ = √εeff/(cZ₀). This equivalent circuit approximately represents the attenuation and phase constant at the operating frequency under the low-loss assumption. It is valid at that single frequency only; it is not an exact broadband distributed circuit.${a&&!finite(q.R)?' R′ and G′ are unavailable because conductor loss is unavailable for this case; L′ and C′ remain valid.':''}</div>`;
}
/* I01: the S-parameter description depends on the state of the CURRENT result (practical / ideal-lossless / loss unavailable) */
function sNote(R,a,ideal){
 const base='The exact operating-frequency values are evaluated separately from the sweep. ';
 if(ideal)return base+'Ideal-lossless mode is selected: conductor and dielectric attenuation are intentionally excluded, so these S-parameters describe an idealised lossless line, not the practical line.';
 const st=sweepStats(R);
 if(a.loss_status==='conductor_loss_unavailable')return base+'Practical lossy S-parameters are unavailable for this case because conductor loss cannot be evaluated; they have not been silently replaced with ideal-lossless results.';
 return base+'The displayed S-parameters represent the practical low-loss line (conductor and dielectric attenuation included).'+(st.unav?' At sweep frequencies where conductor loss is unavailable, practical S-parameters are unavailable and are shown as gaps, not replaced with ideal-lossless results.':'');
}
function renderResult(){
 const r=$('#result'),R=okRun();
 r.setAttribute('aria-labelledby','tab-'+S.view);
 if(S.view!=='field')EF={kind:'not_displayed'};
 if(S.view==='field'){renderField(r);return}
 if(S.view==='circuit'){renderCircuit(r);return}
 if(!R){r.innerHTML=emptyFor();return}
 const a=R.at_f0,ideal=a.loss_status==='ideal_lossless';
 const f0txt=fmtGHz(a.f/1e9),mode=ideal?'Ideal lossless (separate idealisation)':a.loss_status==='conductor_loss_unavailable'?'Practical low-loss · conductor loss unavailable':'Practical low-loss · smooth copper';
 r.innerHTML=`<p class="small" style="margin:0 0 8px"><span class="pill">CALCULATED</span> ${esc(mode)} · fixed geometry throughout the sweep · real-impedance line, Zref = ${esc(String(S.raw.zref))} Ω.</p>
 <div class="markerrow"><label for="mk" class="small"><b>Frequency marker</b></label><input type="range" id="mk" min="0" max="${R.sweep.length-1}" step="1" value="0"><button type="button" class="secondary" id="mkf0">Operating frequency (${f0txt} GHz)</button></div>
 <div class="readout" id="ro" aria-live="polite"></div><div id="plots" class="plotgrid"></div>
 <div class="note">${S.view==='s'?sNote(R,a,ideal):'Z₀ and εeff are the dispersive values; attenuation is conductor (Wheeler, smooth copper) plus dielectric.'}</div>`;
 $('#mk').oninput=e=>{S.marker=Number(e.target.value);updateMarker()};
 $('#mkf0').onclick=()=>{S.marker='f0';updateMarker()};
 drawPlots();
}
/* ---------- keyboard-accessible tab helper ---------- */
function tablist(box,tabs,onSelect){
 box.addEventListener('keydown',e=>{
  const i=tabs.indexOf(document.activeElement);if(i<0)return;
  let n=null;
  if(e.key==='ArrowRight'||e.key==='ArrowDown')n=(i+1)%tabs.length;
  else if(e.key==='ArrowLeft'||e.key==='ArrowUp')n=(i-1+tabs.length)%tabs.length;
  else if(e.key==='Home')n=0;else if(e.key==='End')n=tabs.length-1;
  if(n==null)return;e.preventDefault();onSelect(tabs[n]);tabs[n].focus();
 });
}
function setSel(tabs,btn,attr){tabs.forEach(b=>{const on=b===btn;b.setAttribute(attr,on?'true':'false');b.tabIndex=on?0:-1;b.classList.toggle('active',on)})}
/* ---------- Phase 8: bounded numeric steppers.  Limits come ONLY from MicrostripValidation.RANGES / W_OVER_H (no copy here); only the step sizes are UI choices.
 *  An arrow never leaves the permitted range, never touches another field and never changes a typed value that is invalid/blank (both arrows are then disabled). ---------- */
const STEP={er:0.1,tand:0.001,h:0.1,t:1,sigma:1e6,z:1,w:0.1,f0:0.1,theta:1,len:1,zref:1,fstart:0.1,fstop:0.1};
const r12=x=>Number(x.toPrecision(12));
const numOf=k=>{const p=P.parseText(inp(k).value);return typeof p==='number'&&isFinite(p)?p:null};
const decimalsOf=x=>{const m=/^[+-]?\d*(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(String(x));return m?Math.max(0,Math.min(12,(m[1]?m[1].length:0)-(m[2]?parseInt(m[2],10):0))):0};
const trimZ=t=>t.indexOf('.')>=0?t.replace(/\.?0+$/,''):t;
function stepBounds(k){
 if(k==='w'){const h=numOf('h'),R=V.RANGES.h_mm;if(h===null||h<R.min||h>R.max)return null;return{lo:r12(V.W_OVER_H.min*h),hi:r12(V.W_OVER_H.max*h)}}   // dynamic strip-width range 0.1h..10h
 const R=V.RANGES[F[k].vf];return R?{lo:R.min,hi:R.max}:null;
}
/* text of the stepped value: keeps the decimal precision typed by the student, and scientific notation if that is how the field was written */
function stepText(k,v,cur,bnd,clamped){
 const t=inp(k).value.trim(),em=/^([+-]?\d*\.?\d*)([eE])([+-]?\d+)$/.exec(t);
 if(em){
  if(v===0)return '0';
  let e=parseInt(em[3],10),m=v/Number('1e'+e);
  if(!(Math.abs(m)>=1&&Math.abs(m)<10)){e=Math.floor(Math.log10(Math.abs(v)));m=v/Number('1e'+e);if(m>=10-1e-9){m/=10;e++}}
  const dm=Math.max(decimalsOf(em[1]),decimalsOf(r12(STEP[k]/Number('1e'+e))),clamped?decimalsOf(r12(bnd/Number('1e'+e))):0);
  return trimZ(m.toFixed(Math.min(12,dm)))+em[2]+e;
 }
 const dec=Math.min(12,Math.max(decimalsOf(t),decimalsOf(STEP[k]),clamped?decimalsOf(bnd):0));
 return trimZ(Number(v.toFixed(dec)).toFixed(dec));
}
function dependentOK(k,val){   // returns null when fine, else the reason text
 if(k==='h'&&S.mode==='analysis'&&isActive('w')){   // keep a valid strip width inside 0.1h..10h; if W is already out of range the arrow is free
  const W=numOf('w'),h0=numOf('h');
  if(W!==null&&W>0&&h0>0){const tol=V.W_OVER_H.rel_tol,u0=W/h0,ok0=u0>=V.W_OVER_H.min*(1-tol)&&u0<=V.W_OVER_H.max*(1+tol);
   if(ok0){const u=W/val;if(!(u>=V.W_OVER_H.min*(1-tol)&&u<=V.W_OVER_H.max*(1+tol)))return 'Limited by the strip width W (W/h must stay between '+V.W_OVER_H.min+' and '+V.W_OVER_H.max+')'}}
 }
 if(k==='fstart'||k==='fstop'){
  const o=numOf(k==='fstart'?'fstop':'fstart'),R=V.RANGES.sweep_start_GHz;
  if(o!==null&&o>=R.min&&o<=R.max){const g=k==='fstart'?V.sweepGrid(val,o,V.SWEEP_POINTS):V.sweepGrid(o,val,V.SWEEP_POINTS);
   if(g.status!=='ok')return k==='fstart'?'Start must stay below the stop frequency':'Stop must stay above the start frequency'}
 }
 return null;
}
function stepPlan(k,dir){
 if(!isActive(k)||(F[k].mode&&F[k].mode!==S.mode))return{ok:false,why:'Not used in the current mode'};
 const cur=numOf(k),b=stepBounds(k);
 if(cur===null||!b)return{ok:false,why:k==='w'?'Enter a valid substrate height h first':'Enter a valid number first'};
 const eps=1e-12*Math.max(1,Math.abs(b.lo),Math.abs(b.hi));
 if(cur<b.lo-eps||cur>b.hi+eps)return{ok:false,why:'Value is outside the allowed range: correct it first'};
 if(dir>0&&cur>=b.hi-eps)return{ok:false,why:'Maximum reached',limit:'max'};
 if(dir<0&&cur<=b.lo+eps)return{ok:false,why:'Minimum reached',limit:'min'};
 let v=cur+dir*STEP[k],clamped=false;
 if(v>b.hi){v=b.hi;clamped=true}else if(v<b.lo){v=b.lo;clamped=true}
 const text=stepText(k,v,cur,dir>0?b.hi:b.lo,clamped),val=P.parseText(text);
 if(typeof val!=='number'||!isFinite(val)||val<b.lo-eps||val>b.hi+eps||val===cur)return{ok:false,why:dir>0?'Maximum reached':'Minimum reached',limit:dir>0?'max':'min'};
 const dep=dependentOK(k,val);if(dep)return{ok:false,why:dep,limit:'dep'};
 return{ok:true,text,val};
}
function updateSteppers(){
 KEYS.forEach(k=>{
  const up=$('#su-'+k),dn=$('#sd-'+k);if(!up||!dn)return;
  const pu=stepPlan(k,1),pd=stepPlan(k,-1),active=document.activeElement;
  [[up,pu],[dn,pd]].forEach(([b,pl])=>{b.disabled=!pl.ok;b.title=pl.ok?'':pl.why});
  if((active===up&&up.disabled)||(active===dn&&dn.disabled)){const o=active===up?dn:up;(o.disabled?inp(k):o).focus({preventScroll:true})}
 });
}
let liveFlip=false;
function announce(t){const l=$('#stepLive');if(l){liveFlip=!liveFlip;l.textContent=t+(liveFlip?'':'\u200b')}}
function doStep(k,dir){
 const pl=stepPlan(k,dir),d=F[k];
 if(!pl.ok){if(pl.limit==='max'||pl.limit==='min')announce(`${d.label}: ${pl.why.toLowerCase()}`);return false}
 const el=inp(k);el.value=pl.text;
 el.dispatchEvent(new Event('input',{bubbles:true}));   // same path as typing: preset sync, validation, stale handling
 const nx=stepPlan(k,dir);
 announce(`${d.label} ${pl.text}${d.unit?' '+d.unit:''}${!nx.ok&&nx.limit==='max'?', maximum':!nx.ok&&nx.limit==='min'?', minimum':''}`);
 return true;
}
/* ---------- Phase 8: Run Simulation status indicator (derived from the real outcome; no timers, no artificial delay) ---------- */
const RSICON={
 ready:'<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="8" cy="8" r="2.2" fill="currentColor"/></svg>',
 running:'<svg class="spin" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-opacity=".25" stroke-width="2"/><path d="M8 2a6 6 0 0 1 6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
 ok:'<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><circle cx="8" cy="8" r="7.5" fill="#247958"/><path d="M4.4 8.3l2.5 2.5 4.8-5.2" fill="none" stroke="#fff" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>',
 warn:'<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M8 1.4L15.2 14H.8z" fill="#b36b00" stroke="#b36b00" stroke-width="1" stroke-linejoin="round"/><path d="M8 6v4M8 11.6v.1" stroke="#fff" stroke-width="1.7" stroke-linecap="round"/></svg>',
 err:'<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><circle cx="8" cy="8" r="7.5" fill="#b3261e"/><path d="M5.2 5.2l5.6 5.6M10.8 5.2l-5.6 5.6" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/></svg>',
 stale:'<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M13.2 8A5.2 5.2 0 1 1 11.7 4.3" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M13.6 1.8v3.6H10z" fill="currentColor"/></svg>'
};
function runStatus(){
 if(S.running)return{state:'running',text:'Running…'};
 const n=Object.keys(S.errs).length;
 if(S.blocked&&n)return{state:'err',text:'Not run — correct the highlighted inputs'};
 if(n)return{state:'warn',text:'Inputs need attention — see the highlighted fields'};
 const o=S.outcome;
 if(!o)return{state:'ready',text:'Ready to run'};
 if(isStale())return{state:'stale',text:'Inputs changed — Run again'};
 const out=o.out;
 if(out.status!=='ok'){const ft=FAILT[out.status];return{state:'err',text:ft?`Calculation not completed — ${ft[1]}`:'Calculation failed — no results'}}
 const R=out.result,a=R.at_f0,ss=sweepStats(R),bad=ss.unsup+ss.unav;
 if(a.loss_status==='conductor_loss_unavailable')return{state:'warn',text:'Completed with warning — practical conductor loss unavailable'+(bad?`; ${bad} of ${ss.n} sweep points unavailable`:'')};
 if(bad)return{state:'warn',text:`Completed with partial results — ${bad} of ${ss.n} sweep points unavailable`};
 return{state:'ok',text:'Simulation completed'};
}
function renderRunStatus(){
 const el=$('#runstatus'),s=runStatus(),t=$('.rt',el);
 if(el.dataset.state!==s.state){el.dataset.state=s.state;$('.ri',el).innerHTML=RSICON[s.state==='ready'?'ready':s.state]}
 if(t.textContent!==s.text)t.textContent=s.text;   // only a real change is announced by the live region
 $('#run').setAttribute('aria-busy',S.running?'true':'false');
}
/* ---------- master render and actions ---------- */
/* I04: presentation caches (sweep data, marker step, circuit numbers) are derived ONLY from the current fresh result; whenever there is none (input change, mode change, reset, failure, initial) they are cleared, whichever tab is selected */
function circuitData(R){const q=R&&R.at_f0.rlgc;return q?{f_GHz:R.at_f0.f/1e9,R:q.R,L:q.L,G:q.G,C:q.C}:null}
function syncPresentation(){
 const R=okRun();
 if(!R){SD=null;CD=null;FSTEP=0;S.marker='f0';return}
 SD=sweepData(R);CD=circuitData(R);const n=SD.f.length;FSTEP=n>1?(SD.f[n-1]-SD.f[0])/(n-1):0;
}
function renderAll(){syncPresentation();renderGeo();renderBanner();renderRunStatus();renderCards();renderResult()}
function refresh(){validateAll();if(S.outcome&&S.outcome.kind==='run'&&isStale()){S.outcome={kind:'cleared'};S.marker='f0'}renderAll()}
function run(){
 const v=validateAll();
 if(v.n){S.blocked=true;const k=KEYS.find(x=>v.errs[x]);inp(k).focus();renderAll();return}
 let out;
 S.blocked=false;S.running=true;renderRunStatus();   // the calculation below is synchronous: no timer, no artificial delay
 try{out=V.run(v.raw)}catch(e){out={status:'non_finite_result',result:null,student_message:STATE_FALLBACK}}
 S.running=false;
 S.outcome={kind:'run',out,snap:snapshot()};S.marker='f0';renderAll();
}
function reset(){
 KEYS.forEach(k=>inp(k).value=F[k].def);
 S.mode='design';S.loss='low';S.preset='fr4';S.geo='3d';S.view='s';S.fview='E';S.marker='f0';S.outcome=null;S.blocked=false;S.running=false;
 $('#loss').value='low';$('#preset').value='fr4';
 setSel(modeTabs,$('#m-design'),'aria-checked');setSel(geoTabs,$('#tab-geo-3d'),'aria-selected');setSel(resTabs,$('#tab-s'),'aria-selected');
 $('#secdet').open=false;
 refresh();
}
/* ---------- wiring ---------- */
buildForm();
const mainTabs=$$('#mainnav [role=tab]'),modeTabs=$$('#modeseg [role=radio]'),geoTabs=$$('#geotabs [role=tab]'),resTabs=$$('#restabs [role=tab]');
/* Concept tab figure: the approved cross-section drawn by MicrostripGeometry from its neutral (schematic) source; no input or result is used */
function renderConceptFig(){const d=$('#conceptFig');if(!d||S.page!=='concept')return;const cw=d.clientWidth>0?d.clientWidth-14:640;d.innerHTML=G.render('cross',{kind:'neutral',geo:null,reason:'design_before_run'},{cssWidth:cw}).svg}
function selMain(b){S.page=b.id.replace('tab-','');setSel(mainTabs,b,'aria-selected');['sim','concept','why'].forEach(p=>{$('#'+p).classList.toggle('hidden',p!==S.page)});if(S.page==='sim')renderAll();if(S.page==='concept')renderConceptFig()}
function selMode(b){S.mode=b.dataset.mode;setSel(modeTabs,b,'aria-checked');refresh()}
function selGeo(b){S.geo=b.dataset.geo;setSel(geoTabs,b,'aria-selected');renderGeo()}
function selRes(b){S.view=b.dataset.view;setSel(resTabs,b,'aria-selected');renderResult()}
[[mainTabs,'#mainnav',selMain],[modeTabs,'#modeseg',selMode],[geoTabs,'#geotabs',selGeo],[resTabs,'#restabs',selRes]].forEach(([t,sel,fn])=>{tablist($(sel),t,fn);t.forEach(b=>b.addEventListener('click',()=>fn(b)))});
$('#inputs').addEventListener('input',e=>{
 const k=e.target.dataset&&e.target.dataset.key;if(!k)return;
 if(F[k].mat)syncPresetFromValues();
 refresh();
});
$('#inputs').addEventListener('submit',e=>e.preventDefault());
$('#inputs').addEventListener('mousedown',e=>{if(e.target.closest&&e.target.closest('.stp-b'))e.preventDefault()});   // keep the caret/focus in the field; the click still fires
$('#inputs').addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('.stp-b');if(!b||b.disabled)return;doStep(b.dataset.k,Number(b.dataset.dir))});
$('#inputs').addEventListener('keydown',e=>{
 const k=e.target.dataset&&e.target.dataset.key;if(!k||e.target.readOnly||e.target.disabled||e.altKey||e.ctrlKey||e.metaKey)return;
 if(e.key==='ArrowUp'||e.key==='ArrowDown'){e.preventDefault();doStep(k,e.key==='ArrowUp'?1:-1)}
});
$('#preset').addEventListener('change',e=>{applyPreset(e.target.value);if(e.target.value==='custom')inp('er').focus();refresh()});
$('#loss').addEventListener('change',e=>{S.loss=e.target.value;refresh()});
$('#run').addEventListener('click',run);
$('#run').addEventListener('keydown',e=>{if(e.key===' '){e.preventDefault();run()}});
$('#reset').addEventListener('click',()=>{reset();$('#run').focus()});
let rt;
window.addEventListener('resize',()=>{clearTimeout(rt);rt=setTimeout(()=>{renderConceptFig();if(S.page==='sim'){renderGeo();if(okRun()&&(S.view==='s'||S.view==='z'))drawPlots();if(S.view==='field'){if(S.fview==='E')drawEField();else drawHField()}}},120)});
/* read-only test hook: the last run output and the in-memory sweep data (no setters) */
window.MicrostripApp=Object.freeze({lastRun:()=>S.outcome&&S.outcome.kind==='run'&&!isStale()?S.outcome.out:null,state:()=>({mode:S.mode,loss:S.loss,page:S.page,geo:S.geo,view:S.view,marker:S.marker,stale:isStale(),hasOutcome:!!S.outcome}),rawInputs:()=>JSON.parse(JSON.stringify(S.raw||{})),sweepData:()=>SD,circuitData:()=>CD,geometry:()=>JSON.parse(JSON.stringify(GEO)),fieldAvailability:()=>G.fieldAvailability(fresh()),fieldView:()=>JSON.parse(JSON.stringify(EF))});
refresh();
})();
