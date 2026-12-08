/* Accessible SVG score distribution; the server owns the statistical cohort. */
(function(root){
  'use strict';
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const percent=value=>value==null?'—':Number(value).toFixed(1)+'%';
  const duration=value=>`${Math.floor(Math.max(0,value||0)/60)}:${String(Math.floor(Math.max(0,value||0)%60)).padStart(2,'0')}`;
  function rank(seed,email){let n=2166136261;for(const byte of new TextEncoder().encode(seed+email))n=Math.imul(n^byte,16777619)>>>0;return n;}
  function svg(report){
    const s=report.statistics,left=48,top=28,width=720,height=200,bottom=top+height;
    const x=v=>left+(v-s.axisMin)/(s.axisMax-s.axisMin)*width,y=v=>bottom-v/s.yMax*height;
    const line=(a,b,c,d,color,extra='')=>`<line x1="${a}" y1="${b}" x2="${c}" y2="${d}" stroke="${color}" ${extra}/>`;
    const text=(a,b,value,extra='')=>`<text x="${a}" y="${b}" ${extra}>${esc(value)}</text>`;
    const markers=s.count?[['Average',s.mean,'#5cb7ff'],['Median',s.median,'#d28eea'],['-1 SD',s.mean-s.stddev,'#f2b656'],['+1 SD',s.mean+s.stddev,'#f2b656']]:[];
    let body='';const step=Math.max(1,Math.ceil(s.yMax/4));
    for(let i=0;i<=4;i++){const value=i*step;if(value>s.yMax)continue;body+=line(left,y(value),left+width,y(value),'currentColor','opacity=".14"')+text(left-10,y(value)+4,value,'text-anchor="end"');}
    (report.bins||[]).forEach((count,i)=>{body+=`<rect x="${x(i*10)+1}" y="${y(count)}" width="${x(i*10+10)-x(i*10)-2}" height="${bottom-y(count)}" fill="#38647b" opacity=".65"><title>${i*10}–${(i+1)*10}%: ${count} students</title></rect>`;});
    if(report.curve?.length)body+=`<path d="${report.curve.map((p,i)=>(i?'L':'M')+x(p[0]).toFixed(3)+','+y(p[1]).toFixed(3)).join(' ')}" fill="none" stroke="#47c5a4" stroke-width="2.5"/>`;
    markers.forEach(([label,value,color],i)=>{body+=line(x(value),top,x(value),bottom,color,`stroke-width="1.5" stroke-dasharray="${i<2?'6 3':'2 3'}"`)+`<title>${esc(label+' '+percent(value))}</title>`;});
    (report.cohort||[]).forEach(row=>{const tip=`${row.name} · ${percent(row.percent)} · Active ${duration(row.activeSeconds)} · Elapsed ${duration(row.elapsedSeconds)}`;body+=`<g class="exam-score-point" tabindex="0" role="img" aria-label="${esc(tip)}"><title>${esc(tip)}</title><circle cx="${x(row.percent)}" cy="${y(row.plotY)}" r="5" fill="#bbdef5" stroke="#102434" stroke-width="1.5"/></g>`;});
    for(let tick=s.axisMin;tick<=s.axisMax;tick+=20)body+=text(x(tick),bottom+19,tick+'%','text-anchor="middle"');
    body+=text(left+width/2,274,'Exam score (%)','text-anchor="middle"')+text(left,14,'Students');
    const legend=markers.map(([label,value,color])=>`<span style="--marker:${color}"><i></i>${esc(label)} <strong>${percent(value)}</strong></span>`).join('');
    return `<div class="exam-score-chart"><svg viewBox="0 0 800 286" role="img" aria-label="Score distribution; average ${percent(s.mean)}, median ${percent(s.median)}, population standard deviation ${percent(s.stddev)}">${body}</svg></div><div class="exam-score-legend">${legend}<span style="--marker:#47c5a4"><i></i>Fitted normal reference</span></div><p class="exam-score-tooltip" role="status" data-score-tooltip>Hover or focus a score dot to see the student and exam duration.</p>${!s.count?'<p>No fully graded completed attempts yet.</p>':!report.curve?.length?'<p>A normal curve needs at least two distinct graded scores. Coincident markers share a score.</p>':''}`;
  }
  function bind(container){
    const tip=container.querySelector('[data-score-tooltip]');
    const show=event=>{const point=event.target.closest?.('.exam-score-point');if(point)tip.textContent=point.querySelector('title').textContent;};
    container.onpointerover=show;container.onfocusin=show;
  }
  const api={svg,bind,rank,percent,duration};
  if(typeof module==='object'&&module.exports)module.exports=api;else root.LabExamChart=api;
})(typeof window==='object'?window:globalThis);
