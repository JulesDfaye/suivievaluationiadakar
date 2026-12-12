
const post=async(p,b)=>{const r=await fetch("http://127.0.0.1:8765"+p,{method:"POST",body:JSON.stringify(b)});const j=await r.json();if(j.error)throw new Error("SQL: "+j.error);return j};
class S{constructor(sql){this.sql=sql;this.p=[]}bind(...a){const s=new S(this.sql);s.p=a;return s}
 async all(){const j=await post("/q",{sql:this.sql,params:this.p});return{results:j.results,success:true}}
 async first(){const j=await post("/q",{sql:this.sql,params:this.p});return j.results[0]||null}
 async run(){const j=await post("/q",{sql:this.sql,params:this.p});return{success:true,meta:{changes:j.changes}}}}
export const D1={prepare:(sql)=>new S(sql),batch:async(st)=>{const j=await post("/batch",st.map(s=>({sql:s.sql,params:s.p})));return j.map(x=>({results:x.results,success:true}))}};
