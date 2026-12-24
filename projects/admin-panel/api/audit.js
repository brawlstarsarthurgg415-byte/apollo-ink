import {json,adminOr401,supabaseAdmin} from "./_lib.js";
export default async function handler(req,res){
 if(req.method!=="GET")return json(res,405,{error:"Método não permitido."});
 const auth=await adminOr401(req,res);if(!auth)return;
 const response=await supabaseAdmin("apollo_admin_audit?select=action,target,details,created_at,actor_id&order=created_at.desc&limit=100");
 if(!response.ok)return json(res,503,{error:"Histórico ainda não disponível."});
 const events=await response.json();
 return json(res,200,{events:events.map(event=>({...event,action_label:({catalog_visibility_changed:"Visibilidade do catálogo alterada",catalog_display_name_changed:"Nome de exibição alterado",folder_rename_pr_created:"Proposta de renomeação criada",login_success:"Sessão iniciada",logout:"Sessão encerrada"})[event.action]||event.action}))});
}