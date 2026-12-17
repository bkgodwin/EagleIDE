/* Released personal exam evidence, with an anonymous class distribution. */
(function () {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char =>
    ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const percent = value => value == null ? 'Awaiting score' : Number(value).toFixed(1) + '%';
  let current;
  async function open(id) {
    current?.close();
    const token = window.EagleIDE.getContext().USER_TOKEN;
    const previous = document.activeElement;
    const dialog = document.createElement('dialog');
    dialog.className = 'exam-student-performance';
    dialog.setAttribute('aria-labelledby','examPersonalTitle');
    dialog.innerHTML = '<header><h2 id="examPersonalTitle">Exam performance</h2><button type="button" class="btn secondary" data-close>Close</button></header><p role="status" data-status>Loading your report…</p><div data-report></div>';
    document.body.append(dialog);
    const abort = new AbortController();
    let timer, sequence = 0, attemptId = '', distribution, compact = window.innerWidth < 700;
    const valid = () => dialog.isConnected && token === window.EagleIDE.getContext().USER_TOKEN;
    function close() {
      clearTimeout(timer);
      abort.abort();
      dialog.remove();
      window.removeEventListener('eagle-context-updated', accountChanged);
      window.removeEventListener('resize', resized);
      if(previous?.isConnected && token===window.EagleIDE.getContext().USER_TOKEN) previous.focus({preventScroll:true});
    }
    function accountChanged() { if (!valid()) close(); }
    dialog.oncancel = event => {event.preventDefault();close();};
    dialog.querySelector('[data-close]').onclick = close;
    window.addEventListener('eagle-context-updated', accountChanged);
    function renderChart() {
      const chart=dialog.querySelector('[data-distribution]');
      if(!chart || !distribution)return;
      chart.innerHTML=window.LabExamChart.svg(distribution,{compact});
      window.LabExamChart.bind(chart);
      if(!distribution.cohort.some(row=>row.isOwn)) {
        const note=document.createElement('p');
        note.textContent='Your attempt will appear on the distribution when it is fully graded and included in class statistics.';
        chart.append(note);
      }
    }
    function resized() {
      const next=window.innerWidth<700;
      if(next!==compact){compact=next;renderChart();}
    }
    window.addEventListener('resize', resized);
    current = {close};
    dialog.showModal();
    function grid(headers, rows) {
      return '<div class="exam-report-table"><table><thead><tr>'+headers.map(x=>'<th>'+esc(x)+'</th>').join('')+
        '</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map((x,i)=>'<td data-label="'+esc(headers[i])+'">'+esc(x)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
    }
    async function load() {
      const version = ++sequence;
      try {
        const response = await fetch('/api/lab-exams/'+encodeURIComponent(id)+'/student-report'+(attemptId?'?attemptId='+encodeURIComponent(attemptId):''), {
          headers:{'X-User-Token':token},cache:'no-store',signal:AbortSignal.any([abort.signal,AbortSignal.timeout(20000)])
        });
        const result = await response.json();
        if (!valid() || version !== sequence) return;
        if (!response.ok || !result.ok) {
          if (response.status === 403) dialog.querySelector('[data-report]').replaceChildren();
          throw Error(result.error || 'Could not load your report.');
        }
        const s = result.student;
        dialog.querySelector('h2').textContent = result.name;
        dialog.querySelector('[data-status]').textContent = s.gradingPending?'Some questions are awaiting teacher grading.':s.gradingExcluded?'This attempt is excluded from grading.':'';
        const scores = [['Raw score',s.score+' / '+s.maximum],['Raw percentage',percent(s.rawPercent)],['Recorded grade',percent(s.recordedPercent)]];
        if (result.curve !== 'none') scores.push(['Curved percentage',percent(s.percent)]);
        const questionRows = s.questionResults.map((q,i)=>[i+1,q.question,q.status==='scored'?q.score+' / '+q.maximum:q.status==='voided'?'Voided':'Awaiting score']);
        const coverageRows = s.coverage.map(item=>[item.name,item.status==='scored'?percent(item.percent):{untested:'Not tested',pending:'Awaiting score',unknown:'Coverage unknown'}[item.status],item.scored]);
        dialog.querySelector('[data-report]').innerHTML = `
          <div class="exam-personal-heading"><p>${esc(s.name)}</p><label>Released attempt<select data-attempt>${result.attempts.map(a=>`<option value="${esc(a.id)}" ${a.number===s.attempt?'selected':''}>Attempt ${a.number}</option>`).join('')}</select></label></div>
          <div class="exam-analysis-overview">${scores.map(([label,value])=>`<div class="exam-analysis-metric"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`).join('')}</div>
          <section class="exam-personal-chart"><h3>Your position in the class</h3><p>${result.curve==='none'?'Raw exam scores': 'Class scores include the curve: '+esc(result.curve)}. Only completed, fully graded recorded scores contribute.</p><div data-distribution></div></section>
          <div class="exam-analysis-sections"><section class="exam-analysis-panel"><header><h3>Question results</h3></header>${grid(['#','Question','Score'],questionRows)}</section>
          <section class="exam-analysis-panel"><header><h3>Skills or topics</h3></header>${result.coveragePrepared?grid(['Item','Result','Scored questions'],coverageRows):'<p>Coverage has not been prepared.</p>'}${result.coverageStale?'<p>Coverage is awaiting an update from your teacher.</p>':''}</section></div>`;
        distribution=result.distribution;
        renderChart();
        dialog.querySelector('[data-attempt]').onchange = event => {attemptId=event.target.value;load();};
      } catch (error) {
        if (valid() && version === sequence) dialog.querySelector('[data-status]').textContent = error.message;
      } finally {
        clearTimeout(timer);
        if (valid()) timer = setTimeout(load, 20000);
      }
    }
    await load();
  }
  window.StudentExamReport = {open};
})();
