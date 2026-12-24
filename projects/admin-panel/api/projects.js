import {json,adminOr401,supabaseAdmin,requireGithub,github} from "./_lib.js";
async function contents(path,ref,config){return github("/repos/"+config.owner+"/"+config.repo+"/contents/"+path.split("/").map(encodeURIComponent).join("/")+"?ref="+encodeURIComponent(ref));}
export default async function handler(req,res){
 if(req.method!=="GET")return json(res,405,{error:"Método não permitido."});
 const auth=await adminOr401(req,res);if(!auth)return;
 const config=requireGithub(res);if(!config)return;
 try{
  const [prs,catalogResponse]=await Promise.all([
   github("/repos/"+config.owner+"/"+config.repo+"/pulls?state=open&per_page=50"),
   supabaseAdmin("apollo_admin_catalog?select=slug,display_name,enabled,updated_at")
  ]);
  const catalog=catalogResponse.ok?await catalogResponse.json():[],projects=[];
  for(const group of ["apps","projects"]){
   let dirs=[];try{dirs=await contents(group,config.branch,config);}catch{dirs=[];}
   for(const dir of dirs.filter(item=>item.type==="dir")){
    let description="";
    try{const readme=await contents(group+"/"+dir.name+"/README.md",config.branch,config);const decoded=Buffer.from(readme.content||"","base64").toString("utf8");description=decoded.split("\n").find(line=>line.trim()&&!line.startsWith("#"))?.slice(0,180)||"";}catch{}
    if(!description){try{const manifest=await contents(group+"/"+dir.name+"/package.json",config.branch,config);const data=JSON.parse(Buffer.from(manifest.content||"","base64").toString("utf8"));description=data.description||"Aplicação ou módulo do repositório Apollo Ink.";}catch{description="Aplicação ou módulo do repositório Apollo Ink.";}}
    const name=dir.name.split(/[-_]/).map(s=>s.charAt(0).toUpperCase()+s.slice(1)).join(" ");
    projects.push({slug:group+"/"+dir.name,path:group+"/"+dir.name,name,description,group,html_url:"https://github.com/"+config.owner+"/"+config.repo+"/tree/"+config.branch+"/"+group+"/"+dir.name,status:"unknown",serviceNote:"Hospedagem ainda não mapeada a este projeto no painel."});
   }
  }
  for(const pr of prs.filter(item=>item.draft)){
   const match=(pr.body||"").match(/(?:adiciona|adicionando)\s+`?(projects\/[a-z0-9._-]+)`?/i);
   if(match&&!projects.some(p=>p.path===match[1])){
    const folder=match[1].split("/").pop(),name=folder.split(/[-_]/).map(s=>s.charAt(0).toUpperCase()+s.slice(1)).join(" ");
    projects.push({slug:match[1],path:match[1],name,description:"Proposta em revisão; ainda não está na main e não deve ser tratada como produto pronto.",group:"projects",html_url:pr.html_url,status:"pending",proposal:true,serviceNote:"Código em pull request de rascunho. Nenhuma prontidão operacional foi confirmada."});
   }
  }
  const setupMessage=catalogResponse.ok?"":"Tabela de catálogo ainda não configurada. Execute a migração documentada.";
  return json(res,200,{projects,catalog:Array.isArray(catalog)?catalog:[],setupMessage});
 }catch(error){return json(res,502,{error:"Falha ao consultar o repositório: "+error.message});}
}