import crypto from "node:crypto";
import {json,bodyOf,adminOr401,requireSameOrigin,requireGithub,repoEnv,github,audit} from "../_lib.js";
import {makePlan} from "./rename-plan.js";
export default async function handler(req,res){
 if(req.method!=="POST")return json(res,405,{error:"Método não permitido."});
 if(!requireSameOrigin(req,res))return;
 const auth=await adminOr401(req,res);if(!auth)return;
 const config=requireGithub(res);if(!config)return;
 const body=bodyOf(req),oldPath=String(body.oldPath||""),newPath=String(body.newPath||"");
 if(body.confirm!==true||typeof body.planHash!=="string")return json(res,400,{error:"Confirmação explícita e plano válido são obrigatórios."});
 try{
  const plan=await makePlan(oldPath,newPath,String(body.baseRef||""));
  if(plan.planHash!==body.planHash)return json(res,409,{error:"O repositório mudou desde a análise. Gere um novo plano antes de confirmar."});
  const stamp=new Date().toISOString().replace(/[-:TZ.]/g,"").slice(0,14),suffix=crypto.randomBytes(3).toString("hex");
  const safeName=newPath.split("/").pop().replace(/[^a-zA-Z0-9-]/g,"-").slice(0,22),branch="admin/rename-"+safeName+"-"+stamp+"-"+suffix;
  await github("/repos/"+config.owner+"/"+config.repo+"/git/refs",{method:"POST",body:JSON.stringify({ref:"refs/heads/"+branch,sha:plan.baseSha})});
  const commit=await github("/repos/"+config.owner+"/"+config.repo+"/git/commits/"+plan.baseSha),treeEntries=[];
  for(const file of plan.files){const remainder=file.path.slice(oldPath.length+1);treeEntries.push({path:newPath+"/"+remainder,mode:file.mode||"100644",type:"blob",sha:file.sha});treeEntries.push({path:file.path,mode:file.mode||"100644",type:"blob",sha:null});}
  const nextTree=await github("/repos/"+config.owner+"/"+config.repo+"/git/trees",{method:"POST",body:JSON.stringify({base_tree:commit.tree.sha,tree:treeEntries})});
  const nextCommit=await github("/repos/"+config.owner+"/"+config.repo+"/git/commits",{method:"POST",body:JSON.stringify({message:"Propose folder rename: "+oldPath+" to "+newPath,tree:nextTree.sha,parents:[plan.baseSha]})});
  await github("/repos/"+config.owner+"/"+config.repo+"/git/refs/heads/"+encodeURIComponent(branch),{method:"PATCH",body:JSON.stringify({sha:nextCommit.sha,force:false})});
  const references=plan.references.length?plan.references.map(r=>"- `"+r.path+"`").join("\n"):"Nenhuma referência foi retornada pela busca.";
  const pr=await github("/repos/"+config.owner+"/"+config.repo+"/pulls",{method:"POST",body:JSON.stringify({title:"[Rascunho] Renomear pasta "+oldPath,head:branch,base:plan.baseRef,draft:true,body:"## Proposta gerada pela Apollo Link Admin\n\n- Origem: `"+oldPath+"`\n- Destino: `"+newPath+"`\n- Base: `"+plan.baseRef+"`\n- Arquivos movidos: "+plan.files.length+"\n\n## Referências localizadas\n"+references+"\n\n"+(plan.referencesScanComplete?"A busca de código respondeu.":"ATENÇÃO: busca de referências indisponível; revisão manual completa obrigatória.")+"\n\n## Revisão obrigatória\nOs blobs foram movidos sem reescrever referências. Revise imports, scripts, CI, hospedagem e documentação. Nenhum merge foi realizado."})});
  await audit(auth.user,"folder_rename_pr_created",oldPath+" → "+newPath,{pull_request:pr.number,branch,files:plan.files.length,base:plan.baseRef});
  return json(res,201,{number:pr.number,url:pr.html_url,branch,files:plan.files.length,draft:pr.draft});
 }catch(error){return json(res,502,{error:"A proposta não foi concluída: "+error.message});}
}