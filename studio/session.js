import {duplicateProject} from './projects.js';

// Revisions are owned by the store. A completed write only advances metadata,
// so a keystroke received during that write is retained for the next revision.
export function createSession(store, initial, onState=()=>{}) {
  let project=initial, dirty=initial.revision===0, timer, pending, lastError;
  const changed=()=>onState({project,dirty,error:lastError,mode:store.mode});
  const schedule=()=>{
    clearTimeout(timer);
    timer=setTimeout(()=>flush().catch(()=>{}),260);
  };
  function change(values) { project={...project,...values}; dirty=true; lastError=null; changed(); schedule(); }
  async function write(){
    while(dirty){
      const snapshot=project;
      let saved;
      try { saved=await store.save(snapshot); }
      catch(error){
        if(error.code==='CONFLICT'){
          project=duplicateProject(project);
          onState({conflict:true,project,dirty:true,mode:store.mode});
          continue;
        }
        lastError=error;changed();throw error;
      }
      dirty=snapshot!==project;
      project={...project,revision:saved.revision,createdAt:saved.createdAt,updatedAt:saved.updatedAt};
      lastError=null;changed();
    }
    return project;
  }
  function flush(){
    clearTimeout(timer);
    if(!pending) pending=write().finally(()=>{pending=null;});
    return pending;
  }
  async function open(next){
    await flush();
    project=next;lastError=null;dirty=project.revision===0;changed();if(dirty) schedule();
  }
  if(dirty) schedule();
  return {get project(){return project;},get dirty(){return dirty;},change,flush,open};
}
