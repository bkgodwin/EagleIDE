/* Public agendas are published snapshots; they never create workspace files. */
(function () {
  'use strict';
  const $=id=>document.getElementById(id), context=()=>window.EagleIDE?.getContext?.()||{};
  const guest=()=>context().guestWorkspace??!(context().USER_TOKEN||context().TEACHER_TOKEN||context().ADMIN_TOKEN||context().WIKI_MANAGER_TOKEN);
  const identity=()=>JSON.stringify([context().USER_TOKEN,context().TEACHER_TOKEN,context().ADMIN_TOKEN,guest()]);
  let directory, pending, teacher='', classId='', account=identity(), generation=0, data;
  async function json(url){
    const response=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(10000)}),body=await response.json();
    if(!response.ok||!body.ok)throw Error(body.error||'The public agenda could not load.');
    return body;
  }
  function currentWeek(){const date=new Date();date.setDate(date.getDate()-(date.getDay()+6)%7);return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;}
  function placeholder(){
    const week=currentWeek();
    window.LessonPlanRenderer.render($('studentLessonPlanHost'),{selected_week:week,plan:{week_start:week,days:{}}});
    $('publicAgendaPrompt').hidden=false;
    $('publicAgendaPrompt').textContent=teacher?'Now, select a class':'First, select a teacher';
    $('studentLessonPlanHeading').textContent='Weekly agenda';
    $('studentLessonPlanPrevious').disabled=$('studentLessonPlanNext').disabled=true;
    $('studentLessonPlanWeekLabel').textContent='';$('publicClassFeatured').hidden=true;
  }
  async function catalog(){
    if(directory)return directory;
    if(!pending)pending=json('/api/lesson-plans/catalog').then(result=>directory=result.teachers).finally(()=>pending=null);
    return pending;
  }
  function options(select,rows,prompt,selected){
    select.replaceChildren(new Option(prompt,''));
    rows.forEach(item=>select.append(new Option(item.name,item.id,false,item.id===selected)));
  }
  async function load(week=''){
    if(!guest()||!$('studentLessonPlanSection'))return;
    const version=++generation,key=identity(),selected=classId;
    $('studentLessonPlanSection').hidden=false;$('publicAgendaControls').hidden=false;
    if(!selected)placeholder();
    $('studentLessonPlanStatus').textContent=selected?'Loading public agenda…':'';
    try{
      const teachers=await catalog();
      if(version!==generation||key!==identity()||!guest())return;
      options($('publicAgendaTeacher'),teachers,'Select a teacher',teacher);
      const classes=teachers.find(item=>item.id===teacher)?.classes||[];
      options($('publicAgendaClass'),classes,'Select a class',classId);
      $('publicAgendaClass').disabled=!teacher;
      if(!selected)return;
      const result=await json(`/api/lesson-plans/classes/${encodeURIComponent(selected)}${week?'?week='+encodeURIComponent(week):''}`);
      if(version!==generation||key!==identity()||selected!==classId||!guest())return;
      data=result;$('publicAgendaPrompt').hidden=true;
      $('studentLessonPlanHost').dataset.publicView='true';
      window.LessonPlanRenderer.render($('studentLessonPlanHost'),result,{publicPage:true});
      $('studentLessonPlanHeading').textContent=`${result.class.name} · Agenda`;
      $('studentLessonPlanWeekLabel').textContent=result.selected_week;
      $('studentLessonPlanPrevious').disabled=!result.previous_week;$('studentLessonPlanNext').disabled=!result.next_week;
      $('studentLessonPlanStatus').textContent='';
      const featured=$('publicClassFeatured');featured.replaceChildren();featured.hidden=!result.featured?.length;
      if(result.featured?.length){const title=document.createElement('h3');title.textContent='Featured class content';featured.append(title);}
      (result.featured||[]).forEach(item=>{const link=document.createElement('a');link.href='/wiki/'+encodeURIComponent(item.slug);link.className='lesson-plan-resource-tile';link.textContent=item.title;featured.append(link);});
      $('studentLessonPlanHost').querySelectorAll('[data-asset-id]').forEach(button=>{button.title='Open this example in the temporary IDE';});
    }catch(error){if(version===generation&&key===identity())$('studentLessonPlanStatus').textContent=error.message;}
  }
  $('publicAgendaTeacher')?.addEventListener('change',event=>{teacher=event.target.value;classId='';data=null;load();});
  $('publicAgendaClass')?.addEventListener('change',event=>{classId=event.target.value;data=null;load();});
  document.addEventListener('click',async event=>{
    const button=event.target.closest?.('#studentLessonPlanHost[data-public-view="true"] [data-asset-id]');
    if(!button||!guest()||!data)return;
    event.preventDefault();event.stopImmediatePropagation();button.disabled=true;
    const key=identity(),selected=classId,week=data.selected_week;
    try{
      const result=await json(`/api/lesson-plans/classes/${encodeURIComponent(selected)}/${week}/files/${encodeURIComponent(button.dataset.assetId)}`);
      if(key!==identity()||selected!==classId||!guest())return;
      const extension=result.name.split('.').pop().toLowerCase();
      const language={py:'python',js:'javascript',html:'html',css:'css'}[extension]||'python';
      if(!await context().setEditorSnapshot({code:result.source,language,fileName:result.name,source:'public-agenda'}))return;
      window.WikiReader.showIDE(true);
    }catch(error){alert(error.message);}finally{button.disabled=false;}
  });
  window.addEventListener('eagle-context-updated',()=>{
    const key=identity();if(key===account)return;account=key;generation++;teacher=classId='';data=null;
    if($('publicAgendaControls'))$('publicAgendaControls').hidden=!guest();
    if(!guest()){$('publicAgendaPrompt').hidden=true;$('studentLessonPlanHost')?.removeAttribute('data-public-view');$('publicClassFeatured').hidden=true;}
    else load();
  });
  window.PublicLessons={load,guest,previous:()=>data?.previous_week&&load(data.previous_week),next:()=>data?.next_week&&load(data.next_week)};
})();
