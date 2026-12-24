import {json,adminOr401,github,repoEnv,envStatus} from "../_lib.js";
async function probe(url,token,apiKey){if(!token)return false;try{const headers={authorization:"Bearer "+token,accept:"application/json"};if(apiKey)headers.apikey=apiKey;const response=await fetch(url,{headers});return response.ok;}catch{return false;}}
export default async function handler(req,res){
 if(req.method!=="GET")return json(res,405,{error:"Método não permitido."});
 const auth=await adminOr401(req,res);if(!auth)return;
 const config=repoEnv(),vars=envStatus();
 try{
  const prs=vars.github?await github("/repos/"+config.owner+"/"+config.repo+"/pulls?state=open&per_page=30"):[];
  const supabaseOk=await probe(process.env.SUPABASE_URL?.replace(/\/$/,"")+"/rest/v1/apollo_admin_catalog?select=slug&limit=1",process.env.SUPABASE_SERVICE_ROLE_KEY,process.env.SUPABASE_SERVICE_ROLE_KEY);
  const vercelOk=await probe("https://api.vercel.com/v9/projects?limit=1",process.env.VERCEL_TOKEN);
  const renderOk=await probe("https://api.render.com/v1/services?limit=1",process.env.RENDER_API_KEY);
  const pullRequests=prs.map(pr=>({number:pr.number,title:pr.title,head:pr.head.ref,base:pr.base.ref,headUrl:"https://github.com/"+config.owner+"/"+config.repo+"/tree/"+encodeURIComponent(pr.head.ref),draft:pr.draft,url:pr.html_url}));
  return json(res,200,{pullRequests,integrations:[
   {name:"GitHub",symbol:"GH",connected:vars.github,controlReady:false,detail:vars.github?"Token presente; API do repositório consultada com sucesso.":"Configure GITHUB_TOKEN com permissões mínimas."},
   {name:"Supabase",symbol:"SB",connected:!!supabaseOk,controlReady:false,detail:supabaseOk?"Banco acessível com credencial server-side.":"Verifique variáveis e aplique a migração do painel."},
   {name:"Vercel",symbol:"V",connected:!!vercelOk,controlReady:false,detail:vercelOk?"Token validado em modo leitura; controle de deploy não implementado.":"Token ausente ou não validado."},
   {name:"Render",symbol:"R",connected:!!renderOk,controlReady:false,detail:renderOk?"Token validado em modo leitura; suspensão não habilitada.":"Token ausente ou não validado."}
  ]});
 }catch(error){return json(res,502,{error:"Não foi possível consultar as pull requests: "+error.message});}
}