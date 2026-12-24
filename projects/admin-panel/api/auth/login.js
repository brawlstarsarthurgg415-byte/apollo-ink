import {json,bodyOf,requireSameOrigin,rateAllowed,recordLoginFailure,clearLoginFailures,authFetch,sessionFromTokens,writeSession,audit} from "../_lib.js";
export default async function handler(req,res){
 if(req.method!=="POST")return json(res,405,{error:"Método não permitido."});
 if(!requireSameOrigin(req,res))return;
 const body=bodyOf(req),email=String(body.email||"").trim().toLowerCase(),password=String(body.password||"");
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||password.length<12||password.length>256)return json(res,400,{error:"Informe o e-mail e uma senha de pelo menos 12 caracteres."});
 if(!process.env.APOLLO_ADMIN_EMAIL||email!==process.env.APOLLO_ADMIN_EMAIL.toLowerCase())return json(res,401,{error:"Não foi possível autenticar esta conta."});
 try{
  if(!(await rateAllowed(req)))return json(res,429,{error:"Muitas tentativas. Aguarde 30 minutos antes de tentar novamente."});
  const response=await authFetch("token?grant_type=password",{method:"POST",body:JSON.stringify({email,password})});
  const data=await response.json().catch(()=>({}));
  if(!response.ok||!data.access_token){await recordLoginFailure(req);return json(res,401,{error:"Credenciais inválidas ou conta não confirmada."});}
  const session=sessionFromTokens(data);
  if(process.env.REQUIRE_MFA==="true"){
   const factorsResponse=await authFetch("factors",{headers:{authorization:"Bearer "+session.accessToken}});
   const factors=factorsResponse.ok?await factorsResponse.json():{};
   if(!(factors.totp||[]).some(f=>f.status==="verified"))return json(res,403,{error:"Ative um autenticador TOTP no Supabase antes de usar a central.",mfaEnrollmentRequired:true});
   writeSession(res,session);return json(res,200,{mfaRequired:true});
  }
  writeSession(res,session);await clearLoginFailures(req);try{await audit(data.user,"login_success",email,{});}catch{}return json(res,200,{user:{email:data.user?.email}});
 }catch(error){return json(res,503,{error:error.message||"Serviço de autenticação indisponível."});}
}