'use client';
import React, {useEffect, useMemo, useRef, useState} from 'react';
import {ArrowDown, ArrowUp, Plus, Trash2, GitBranch, ListPlus, FileCode2, Power, MousePointer2, RotateCcw} from 'lucide-react';
import {scan, emptyMemory, newRung, ladderExamples, timerProgress, type LadderWorkspace, type LadderMemory, type Rung, type ContactKind, type OutputKind, type RungTrace} from '../lib/voltlab/ladder';

type Selection = {rung: number; branch: number; el: number} | {rung: number; out: true} | null;
type Live = {bits: Record<string, boolean>; traces: RungTrace[]; memory: LadderMemory; now: number; powered: boolean};
type Props = {
  workspace: LadderWorkspace;
  onChange: (ws: LadderWorkspace) => void;
  running: boolean;
  /** 'standalone' or a PLC component id. */
  target: string;
  targets: {id: string; label: string}[];
  onTarget: (id: string) => void;
  /** Live data for a PLC on the canvas (inputs come from wiring). */
  plcLive?: Live;
  inputRefs: string[];
  outputRefs: string[];
};

const CELL = 92, ROW = 58, TOP = 26, OUT_W = 120;
const contactKinds: {id: ContactKind; label: string}[] = [{id: 'NO', label: 'NO ─| |─'}, {id: 'NC', label: 'NC ─|/|─'}, {id: 'P', label: 'Rising edge ─|P|─'}, {id: 'N', label: 'Falling edge ─|N|─'}];
const outputKinds: {id: OutputKind; label: string; refType: string}[] = [
  {id: 'COIL', label: 'Coil ( )', refType: 'QM'}, {id: 'NCOIL', label: 'Negated coil (/)', refType: 'QM'},
  {id: 'SET', label: 'Set (S)', refType: 'QMC'}, {id: 'RESET', label: 'Reset (R)', refType: 'QMTC'},
  {id: 'TON', label: 'Timer TON', refType: 'T'}, {id: 'TOF', label: 'Timer TOF', refType: 'T'}, {id: 'TONTOF', label: 'Timer TON-TOF', refType: 'T'},
  {id: 'FLASH', label: 'Flasher', refType: 'T'}, {id: 'CTU', label: 'Counter CTU', refType: 'C'},
];
const lampColors: Record<string, string> = {green: '#2fbf71', red: '#e0483e', yellow: '#f2c230', blue: '#3b8fe0', white: '#eef2f5', orange: '#f08a24'};
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

export default function LadderEditor({workspace, onChange, running, target, targets, onTarget, plcLive, inputRefs, outputRefs}: Props) {
  const [sel, setSel] = useState<Selection>(null);
  const standalone = target === 'standalone';
  const program = workspace.program;
  // Standalone simulation: virtual inputs and an own scan loop while RUN is active.
  const [inputs, setInputs] = useState<Record<string, boolean>>({});
  const [live, setLive] = useState<Live | null>(null);
  const memRef = useRef<LadderMemory>(emptyMemory()), startRef = useRef(0), inputsRef = useRef(inputs);
  useEffect(() => { inputsRef.current = inputs; }, [inputs]);
  useEffect(() => {
    if (!standalone || !running) return;
    startRef.current = performance.now();
    memRef.current = emptyMemory();
    const tick = () => {
      const now = performance.now() - startRef.current;
      const r = scan(program, inputsRef.current, memRef.current, now, true);
      memRef.current = r.memory;
      setLive({bits: r.bits, traces: r.traces, memory: r.memory, now, powered: true});
    };
    // Momentary inputs never stay pressed across runs; switches keep their position.
    const first = setTimeout(() => { setInputs(i => { const kept = Object.fromEntries(Object.entries(i).filter(([k]) => workspace.inputs[k]?.kind === 'switch')); inputsRef.current = kept; return kept; }); tick(); }, 0);
    const id = setInterval(tick, 50);
    return () => { clearTimeout(first); clearInterval(id); };
  }, [standalone, running, program, workspace.inputs]);
  const view: Live | null = standalone ? (running ? live : null) : running ? plcLive ?? null : null;
  const update = (fn: (ws: LadderWorkspace) => void) => { if (running) return; const n = clone(workspace); fn(n); onChange(n); };
  const operands = (types: string) => [
    ...(types.includes('I') ? inputRefs : []), ...(types.includes('Q') ? outputRefs : []),
    ...(types.includes('M') ? Array.from({length: 16}, (_, i) => `M${i + 1}`) : []),
    ...(types.includes('T') ? Array.from({length: 8}, (_, i) => `T${i + 1}`) : []),
    ...(types.includes('C') ? Array.from({length: 8}, (_, i) => `C${i + 1}`) : []),
  ];
  const label = (ref: string) => (ref.startsWith('I') ? workspace.inputs[ref]?.label : ref.startsWith('Q') ? workspace.outputs[ref]?.label : '') || '';
  const selectedRung = sel ? program.rungs[sel.rung] : null;
  const selectedContact = sel && 'el' in sel ? selectedRung?.branches[sel.branch]?.[sel.el] : null;

  const addRung = () => update(ws => { ws.program.rungs.push(newRung(outputRefs[0] || 'Q1')); });
  const addContact = (ri: number, bi: number) => update(ws => { const b = ws.program.rungs[ri].branches[bi]; if (b.length < 8) b.push({kind: 'NO', ref: inputRefs[Math.min(b.length, inputRefs.length - 1)] || 'I1'}); });
  const addBranch = (ri: number) => update(ws => { const r = ws.program.rungs[ri]; if (r.branches.length < 6) r.branches.push([{kind: 'NO', ref: r.output.ref.match(/^[QM]/) ? r.output.ref : 'M1'}]); });
  const deleteSelected = () => {
    if (!sel) return;
    update(ws => {
      const r = ws.program.rungs[sel.rung];
      if ('out' in sel) { ws.program.rungs.splice(sel.rung, 1); return; }
      r.branches[sel.branch].splice(sel.el, 1);
      if (!r.branches[sel.branch].length) r.branches.splice(sel.branch, 1);
      if (!r.branches.length) ws.program.rungs.splice(sel.rung, 1);
    });
    setSel(null);
  };
  const move = (ri: number, d: number) => update(ws => { const j = ri + d; if (j < 0 || j >= ws.program.rungs.length) return; const [r] = ws.program.rungs.splice(ri, 1); ws.program.rungs.splice(j, 0, r); setSel(null); });

  const press = (ref: string, v: boolean) => setInputs(i => { const n = {...i, [ref]: v}; inputsRef.current = n; return n; });
  const bit = (ref: string) => !!view?.bits[ref];

  return <div className="ladder-shell">
    <div className="ladder-toolbar">
      <label className="ladder-target"><span>Program</span>
        <select value={target} onChange={e => { setSel(null); onTarget(e.target.value); }}>
          {targets.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
        </select>
      </label>
      {standalone && <label className="ladder-target"><span>Example</span>
        <select value="" disabled={running} onChange={e => { const ex = ladderExamples.find(x => x.id === e.target.value); if (ex) { onChange(clone(ex.workspace)); setSel(null); } }}>
          <option value="">Load example…</option>
          {ladderExamples.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
      </label>}
      <span className="toolbar-separator"/>
      <button className="btn" disabled={running || program.rungs.length >= 64} onClick={addRung}><ListPlus size={15}/>Rung</button>
      <button className="btn" disabled={running || !sel} onClick={() => sel && addBranch(sel.rung)}><GitBranch size={15}/>Parallel branch</button>
      <button className="btn danger-outline" disabled={running || !sel} onClick={deleteSelected}><Trash2 size={15}/>{sel && 'out' in sel ? 'Delete rung' : 'Delete'}</button>
      <span className={'ladder-state ' + (view ? 'on' : '')}><span/>{view ? (standalone ? 'SCAN · 50 ms' : 'PLC RUN') : running ? 'PLC NO SUPPLY' : 'EDIT · press Run to scan'}</span>
    </div>
    {sel && !running && <div className="ladder-inspector">
      {selectedContact && 'el' in sel && <>
        <label className="field"><span>Contact</span><select value={selectedContact.kind} onChange={e => update(ws => { ws.program.rungs[sel.rung].branches[sel.branch][sel.el].kind = e.target.value as ContactKind; })}>{contactKinds.map(k => <option key={k.id} value={k.id}>{k.label}</option>)}</select></label>
        <label className="field"><span>Operand</span><select value={selectedContact.ref} onChange={e => update(ws => { ws.program.rungs[sel.rung].branches[sel.branch][sel.el].ref = e.target.value; })}>{operands('IQMTC').map(o => <option key={o} value={o}>{o}{label(o) ? ` · ${label(o)}` : ''}</option>)}</select></label>
      </>}
      {selectedRung && 'out' in sel && <>
        <label className="field"><span>Output</span><select value={selectedRung.output.kind} onChange={e => update(ws => { const o = ws.program.rungs[sel.rung].output, k = e.target.value as OutputKind, type = outputKinds.find(x => x.id === k)!.refType; o.kind = k; if (!type.includes(o.ref[0])) o.ref = operands(type)[0]; if (['TON', 'TOF', 'TONTOF', 'FLASH'].includes(k)) o.preset ??= 3; if (k === 'CTU') o.preset ??= 3; })}>{outputKinds.map(k => <option key={k.id} value={k.id}>{k.label}</option>)}</select></label>
        <label className="field"><span>Operand</span><select value={selectedRung.output.ref} onChange={e => update(ws => { ws.program.rungs[sel.rung].output.ref = e.target.value; })}>{operands(outputKinds.find(x => x.id === selectedRung.output.kind)!.refType).map(o => <option key={o} value={o}>{o}{label(o) ? ` · ${label(o)}` : ''}</option>)}</select></label>
        {['TON', 'TOF', 'TONTOF', 'FLASH', 'CTU'].includes(selectedRung.output.kind) && <label className="field"><span>{selectedRung.output.kind === 'CTU' ? 'Preset count' : selectedRung.output.kind === 'FLASH' ? 'Half period · s' : selectedRung.output.kind === 'TONTOF' ? 'On delay · s' : 'Delay · s'}</span><input type="number" min="0" max="3600" step={selectedRung.output.kind === 'CTU' ? 1 : 0.1} value={selectedRung.output.preset ?? 3} onChange={e => update(ws => { ws.program.rungs[sel.rung].output.preset = Math.max(0, Math.min(3600, Number(e.target.value) || 0)); })}/></label>}
        {selectedRung.output.kind === 'TONTOF' && <label className="field"><span>Off delay · s</span><input type="number" min="0" max="3600" step="0.1" value={selectedRung.output.presetOff ?? selectedRung.output.preset ?? 3} onChange={e => update(ws => { ws.program.rungs[sel.rung].output.presetOff = Math.max(0, Math.min(3600, Number(e.target.value) || 0)); })}/></label>}
        <label className="field ladder-comment"><span>Rung comment</span><input maxLength={120} value={selectedRung.comment || ''} onChange={e => update(ws => { ws.program.rungs[sel.rung].comment = e.target.value; })}/></label>
      </>}
    </div>}
    <div className="ladder-body">
      <div className="ladder-rungs">
        {!program.rungs.length && <div className="ladder-empty"><FileCode2 size={28}/><h3>Program kosong</h3><p>Tambahkan rung pertama: kontak di kiri, output di kanan.</p><button className="btn primary" disabled={running} onClick={addRung}><Plus size={15}/>Add rung</button></div>}
        {program.rungs.map((r, ri) => <RungView key={r.id} rung={r} index={ri} trace={view?.traces[ri]} bits={view?.bits} memory={view?.memory} now={view?.now ?? 0} sel={sel} label={label} running={running}
          onSelect={s => setSel(s)} onAddContact={bi => addContact(ri, bi)} onMove={d => move(ri, d)} count={program.rungs.length}/>)}
      </div>
      <aside className="ladder-io">
        <div className="eyebrow">INPUTS</div>
        {inputRefs.map(ref => {
          const cfg = workspace.inputs[ref] ?? {kind: 'push' as const}, on = standalone ? !!inputs[ref] : !!plcLive?.bits[ref];
          return <div className={'io-row ' + (on && view ? 'on' : '')} key={ref}>
            <span className="io-led"/><b>{ref}</b>
            {standalone ? <>
              <input className="io-label" maxLength={40} placeholder="Label" disabled={running} value={cfg.label || ''} onChange={e => update(ws => { ws.inputs[ref] = {...cfg, label: e.target.value}; })}/>
              <select disabled={running} value={cfg.kind} aria-label={`${ref} type`} onChange={e => update(ws => { ws.inputs[ref] = {...cfg, kind: e.target.value as 'push' | 'switch'}; })}><option value="push">Push</option><option value="switch">Switch</option></select>
              <button className={'btn io-btn ' + (on ? 'primary' : '')} disabled={!running} title={cfg.kind === 'push' ? 'Hold to press' : 'Toggle'}
                onPointerDown={e => { if (cfg.kind === 'push') { e.currentTarget.setPointerCapture(e.pointerId); press(ref, true); } }}
                onPointerUp={() => { if (cfg.kind === 'push') press(ref, false); }} onPointerCancel={() => { if (cfg.kind === 'push') press(ref, false); }}
                onClick={() => { if (cfg.kind === 'switch') press(ref, !inputs[ref]); }}>{cfg.kind === 'push' ? <MousePointer2 size={13}/> : <Power size={13}/>}</button>
            </> : <span className="io-hint">wired input</span>}
          </div>;
        })}
        <div className="eyebrow">OUTPUTS</div>
        {outputRefs.map(ref => {
          const cfg = workspace.outputs[ref] ?? {}, on = bit(ref);
          return <div className={'io-row ' + (on ? 'on' : '')} key={ref}>
            <span className="io-lamp" style={{background: on ? lampColors[cfg.color || 'green'] || lampColors.green : undefined}}/><b>{ref}</b>
            {standalone ? <>
              <input className="io-label" maxLength={40} placeholder="Label" disabled={running} value={cfg.label || ''} onChange={e => update(ws => { ws.outputs[ref] = {...cfg, label: e.target.value}; })}/>
              <select disabled={running} value={cfg.color || 'green'} aria-label={`${ref} lamp colour`} onChange={e => update(ws => { ws.outputs[ref] = {...cfg, color: e.target.value}; })}>{Object.keys(lampColors).map(c => <option key={c} value={c}>{c}</option>)}</select>
            </> : <span className="io-hint">{on ? 'L+ → ' + ref : 'off'}</span>}
          </div>;
        })}
        <MemoryTable program={program} view={view}/>
        {standalone && running && <button className="text-btn" onClick={() => { memRef.current = emptyMemory(); setInputs({}); }}><RotateCcw size={13}/> Reset memory</button>}
      </aside>
    </div>
  </div>;
}

function MemoryTable({program, view}: {program: LadderWorkspace['program']; view: Live | null}) {
  const refs = useMemo(() => {
    const s = new Set<string>();
    for (const r of program.rungs) { if (/^[MTC]/.test(r.output.ref)) s.add(r.output.ref); for (const b of r.branches) for (const c of b) if (/^[MTC]/.test(c.ref)) s.add(c.ref); }
    return [...s].sort((a, b) => a[0] === b[0] ? Number(a.slice(1)) - Number(b.slice(1)) : a.localeCompare(b));
  }, [program]);
  if (!refs.length) return null;
  return <><div className="eyebrow">MEMORY · TIMERS · COUNTERS</div><div className="memory-grid">{refs.map(ref => {
    const on = !!view?.bits[ref], c = view?.memory.counters[ref];
    return <span key={ref} className={on ? 'on' : ''}>{ref}{c ? ` = ${c.count}` : ''}</span>;
  })}</div></>;
}

function RungView({rung, index, trace, bits, memory, now, sel, label, running, onSelect, onAddContact, onMove, count}: {
  rung: Rung; index: number; trace?: RungTrace; bits?: Record<string, boolean>; memory?: LadderMemory; now: number; sel: Selection; label: (r: string) => string; running: boolean;
  onSelect: (s: Selection) => void; onAddContact: (b: number) => void; onMove: (d: number) => void; count: number;
}) {
  const cols = Math.max(2, ...rung.branches.map(b => b.length + (running ? 0 : 1)));
  const joinX = 18 + cols * CELL, width = joinX + OUT_W + 40, height = TOP + rung.branches.length * ROW + 6;
  const y = (b: number) => TOP + 22 + b * ROW;
  const live = !!trace, out = !!trace?.out;
  const o = rung.output;
  const isSel = (b: number, e: number) => !!sel && 'el' in sel && sel.rung === index && sel.branch === b && sel.el === e;
  const outSel = !!sel && 'out' in sel && sel.rung === index;
  const timer = ['TON', 'TOF', 'TONTOF', 'FLASH'].includes(o.kind) ? timerProgress(o.kind, memory?.timers[o.ref], now, o.preset ?? 1, o.presetOff ?? o.preset ?? 1) : null;
  const counter = o.kind === 'CTU' ? memory?.counters[o.ref]?.count ?? 0 : null;
  return <section className="rung">
    <div className="rung-head"><span className="rung-no">{String(index + 1).padStart(3, '0')}</span><span className="rung-comment">{rung.comment || ' '}</span>
      {!running && <span className="rung-move"><button className="icon-btn" disabled={index === 0} title="Move up" onClick={() => onMove(-1)}><ArrowUp size={14}/></button><button className="icon-btn" disabled={index === count - 1} title="Move down" onClick={() => onMove(1)}><ArrowDown size={14}/></button></span>}
    </div>
    <svg width={width} height={height} className="rung-svg" role="img" aria-label={`Rung ${index + 1}`}>
      <line x1="6" y1="4" x2="6" y2={height - 2} className="rail on"/>
      <line x1={width - 6} y1="4" x2={width - 6} y2={height - 2} className="rail"/>
      {rung.branches.map((b, bi) => {
        const t = trace?.branches[bi], yy = y(bi);
        const endX = 18 + b.length * CELL;
        return <g key={bi}>
          {b.map((ct, ci) => {
            const x = 18 + ci * CELL, powered = live && !!t?.powered[ci], closed = live && !!t?.closed[ci], v = !!bits?.[ct.ref];
            return <g key={ci} className={'ladder-el ' + (isSel(bi, ci) ? 'selected' : '')} onClick={() => onSelect({rung: index, branch: bi, el: ci})}>
              <rect x={x - 6} y={yy - 26} width={CELL} height={46} className="hit"/>
              <line x1={ci === 0 ? 6 : x - 6} y1={yy} x2={x + 30} y2={yy} className={'wire ' + (powered ? 'on' : '')}/>
              <line x1={x + 50} y1={yy} x2={x + CELL - 6} y2={yy} className={'wire ' + (powered && closed ? 'on' : '')}/>
              <rect x={x + 30} y={yy - 13} width="20" height="26" className={'contact-fill ' + (closed ? 'on' : '')}/>
              <line x1={x + 30} y1={yy - 13} x2={x + 30} y2={yy + 13} className={'bar ' + (live && v ? 'on' : '')}/>
              <line x1={x + 50} y1={yy - 13} x2={x + 50} y2={yy + 13} className={'bar ' + (live && v ? 'on' : '')}/>
              {ct.kind === 'NC' && <line x1={x + 33} y1={yy + 11} x2={x + 47} y2={yy - 11} className="bar"/>}
              {(ct.kind === 'P' || ct.kind === 'N') && <text x={x + 40} y={yy + 4} className="ladder-mid">{ct.kind}</text>}
              <text x={x + 40} y={yy - 17} className="ladder-ref">{ct.ref}</text>
              {label(ct.ref) && <text x={x + 40} y={yy + 25} className="ladder-label">{label(ct.ref).slice(0, 12)}</text>}
            </g>;
          })}
          {!running && b.length < 8 && <g className="ladder-add" onClick={() => onAddContact(bi)}><rect x={endX + 22} y={yy - 11} width="22" height="22" rx="3"/><text x={endX + 33} y={yy + 5}>+</text></g>}
          <line x1={b.length ? endX - 6 : 6} y1={yy} x2={joinX} y2={yy} className={'wire ' + (live && t?.flow ? 'on' : '')}/>
          {bi > 0 && <line x1="6" y1={y(bi - 1)} x2="6" y2={yy} className="rail on"/>}
          {bi > 0 && <line x1={joinX} y1={y(0)} x2={joinX} y2={yy} className={'wire ' + (live && t?.flow ? 'on' : '')}/>}
        </g>;
      })}
      <g className={'ladder-el ' + (outSel ? 'selected' : '')} onClick={() => onSelect({rung: index, out: true})}>
        <rect x={joinX} y={y(0) - 26} width={OUT_W} height={50} className="hit"/>
        <line x1={joinX} y1={y(0)} x2={joinX + 28} y2={y(0)} className={'wire ' + (out ? 'on' : '')}/>
        {['COIL', 'NCOIL', 'SET', 'RESET'].includes(o.kind) ? <>
          <path d={`M${joinX + 38} ${y(0) - 14} q-10 14 0 28 M${joinX + 62} ${y(0) - 14} q10 14 0 28`} className={'coil ' + (live && bits?.[o.ref] ? 'on' : '')}/>
          {live && bits?.[o.ref] && <circle cx={joinX + 50} cy={y(0)} r="10" className="coil-glow"/>}
          <text x={joinX + 50} y={y(0) + 4} className="ladder-mid">{o.kind === 'SET' ? 'S' : o.kind === 'RESET' ? 'R' : o.kind === 'NCOIL' ? '/' : ''}</text>
        </> : <>
          <rect x={joinX + 28} y={y(0) - 17} width="48" height="34" rx="3" className={'fb ' + (live && bits?.[o.ref] ? 'on' : '')}/>
          <text x={joinX + 52} y={y(0) - 3} className="ladder-mid">{o.kind === 'TONTOF' ? 'TON·TOF' : o.kind}</text>
          <text x={joinX + 52} y={y(0) + 10} className="ladder-small">{o.kind === 'CTU' ? `${counter ?? 0}/${o.preset ?? 3}` : timer?.active ? `${timer.elapsed.toFixed(1)}/${(timer.total).toFixed(1)}s` : `${o.preset ?? 1}s`}</text>
          {timer?.active && <rect x={joinX + 30} y={y(0) + 14} width={44 * Math.min(1, timer.total ? timer.elapsed / timer.total : 0)} height="2.5" className="fb-progress"/>}
        </>}
        <line x1={joinX + 76} y1={y(0)} x2={width - 6} y2={y(0)} className="wire"/>
        <text x={joinX + 50} y={y(0) - 20} className="ladder-ref">{o.ref}</text>
        {label(o.ref) && <text x={joinX + 50} y={y(0) + 30} className="ladder-label">{label(o.ref).slice(0, 14)}</text>}
      </g>
    </svg>
  </section>;
}
