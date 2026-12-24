import {json,bodyOf,adminOr401,requireSameOrigin,supabaseAdmin,audit} from "./_lib.js";
export default async function handler(req,res){
 const auth=await adminOr401(req,res);if(!auth)return;
 if(req.method==="GET"){
  const response=await supabaseAdmin("apollo_admin_catalog?select=slug,display_name,enabled,updated_at&order=slug");
  if(!response.ok)return json(res,503,{error:"Tabela de catálogo ainda não configurada."});
  return json(res,200,{catalog:await response.json()});
 }
 if(req.method!=="PATCH")return json(res,405,{error:"Método não permitido."});
 if(!requireSameOrigin(req,res))return;
 const body=bodyOf(req),slug=String(body.slug||"");
 if(!/^(apps|projects)\/[a-z0-9][a-z0-9._-]*$/.test(slug))return json(res,400,{error:"Projeto inválido."});
 const patch={slug,updated_by:auth.user.id};
 if(typeof body.enabled==="boolean")patch.enabled=body.enabled;
 if(typeof body.display_name==="string"){const name=body.display_name.trim();if(!name||name.length>80)return json(res,400,{error:"Nome de exibição inválido."});patch.display_name=name;}
 if(Object.keys(patch).length===2)return json(res,400,{error:"Nenhuma alteração informada."});
 try{
  const response=await supabaseAdmin("apollo_admin_catalog?on_conflict=slug",{method:"POST",headers:{"Prefer":"resolution=merge-duplicates,return=representation"},body:JSON.stringify(patch)});
  if(!response.ok)return json(res,503,{error:"Catálogo indisponível. Execute a migração do painel."});
  const row=(await response.json())[0];
  await audit(auth.user,typeof body.enabled==="boolean"?"catalog_visibility_changed":"catalog_display_name_changed",slug,{enabled:row.enabled,display_name:row.display_name});
  const all=await supabaseAdmin("apollo_admin_catalog?select=slug,display_name,enabled,updated_at&order=slug");
  return json(res,200,{catalog:await all.json()});
 }catch(error){return json(res,503,{error:error.message});}
}