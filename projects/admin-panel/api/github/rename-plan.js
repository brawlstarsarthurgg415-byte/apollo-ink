import crypto from "node:crypto";
import {json,bodyOf,adminOr401,requireSameOrigin,requireGithub,repoEnv,github,validateProjectPath} from "../_lib.js";
async function inspectRef(ref,oldPath){
 const config=repoEnv();
 const base=await github("/repos/"+config.owner+"/"+config.repo+"/git/ref/heads/"+encodeURIComponent(ref));
 const baseSha=base.object.sha,commit=await github("/repos/"+config.owner+"/"+config.repo+"/git/commits/"+baseSha);
 const tree=await github("/repos/"+config.owner+"/"+config.repo+"/git/trees/"+commit.tree.sha+"?recursive=1");
 if(tree.truncated)throw new Error("Árvore do repositório truncada; não é seguro propor esta alteração.");
 return {baseSha,tree,files:tree.tree.filter(item=>item.type==="blob"&&item.path.startsWith(oldPath+"/")).map(item=>({path:item.path,mode:item.mode,sha:item.sha}))};
}
export async function makePlan(oldPath,newPath,requestedRef){
 const config=repoEnv();let ref=requestedRef||config.branch;
 if(!validateProjectPath(oldPath)||!validateProjectPath(newPath)||oldPath===newPath)throw new Error("Caminhos inválidos. Use uma pasta dentro de apps/ ou projects/.");
 if(!/^[A-Za-z0-9._/-]{1,120}$/.test(ref)||ref.startsWith("/")||ref.includes(".."))throw new Error("Branch de origem inválida.");
 if(newPath.startsWith(oldPath+"/")||oldPath.startsWith(newPath+"/"))throw new Error("Não é permitido mover uma pasta para dentro dela mesma.");
 let snapshot=await inspectRef(ref,oldPath);
 if(!snapshot.files.length&&!requestedRef){
  const open=await github("/repos/"+config.owner+"/"+config.repo+"/pulls?state=open&per_page=50");
  for(const pr of open.filter(item=>item.draft)){
   try{const candidate=await inspectRef(pr.head.ref,oldPath);if(candidate.files.length){ref=pr.head.ref;snapshot=candidate;break;}}catch{}
  }
 }
 const files=snapshot.files;
 if(!files.length)throw new Error("A pasta não contém arquivos rastreados na branch base ou em PRs de rascunho.");
 if(snapshot.tree.tree.some(item=>item.path===newPath||item.path.startsWith(newPath+"/")))throw new Error("O caminho de destino já existe na branch de origem.");
 if(files.length>150)throw new Error("A renomeação ultrapassa 150 arquivos; divida a proposta para revisão.");
 let references=[],referencesScanComplete=true,referenceScanMessage="";
 try{const query=encodeURIComponent('"'+oldPath+'" repo:'+config.owner+"/"+config.repo);const found=await github("/search/code?q="+query+"&per_page=100");references=(found.items||[]).map(item=>({path:item.path,url:item.html_url}));}catch{referencesScanComplete=false;referenceScanMessage="Busca de referências indisponível; faça uma revisão manual completa."}
 const planHash=crypto.createHash("sha256").update(JSON.stringify({baseRef:ref,baseSha:snapshot.baseSha,oldPath,newPath,files:files.map(f=>[f.path,f.sha]),references:references.map(r=>r.path),referencesScanComplete})).digest("hex");
 return {baseRef:ref,baseSha:snapshot.baseSha,oldPath,newPath,files,references,referencesScanComplete,referenceScanMessage,planHash,risk:"A PR moverá os arquivos rastreados, mas não reescreverá referências internas automaticamente. Revise imports, caminhos de build, documentação, workflows e configurações antes do merge."};
}
export default async function handler(req,res){
 if(req.method!=="POST")return json(res,405,{error:"Método não permitido."});
 if(!requireSameOrigin(req,res))return;
 if(!await adminOr401(req,res))return;
 if(!requireGithub(res))return;
 try{const body=bodyOf(req);const plan=await makePlan(String(body.oldPath||""),String(body.newPath||""),String(body.baseRef||""));return json(res,200,plan);}
 catch(error){return json(res,400,{error:error.message});}
}