import {json,bodyOf,requireSameOrigin,requireAdmin,authFetch,writeSession,sessionFromTokens,clearLoginFailures,decodeJwt,audit} from "../_lib.js";
export default async function handler(req,res){
 if(req.method!=="POST")return json(res,405,{error:"Método não permitido."});
 if(!requireSameOrigin(req,res))return;
 try{
  const auth=await requireAdmin(req,res,{allowPendingMfa:true});if(!auth)return json(res,401,{error:"Sessão de autenticação expirou."});
  if(process.env.REQUIRE_MFA!=="true")return json(res,400,{error:"Segundo fator não está habilitado nesta implantação."});
  const body=bodyOf(req),headers={authorization:"Bearer "+auth.session.accessToken};
  const factorsResponse=await authFetch("factors",{headers});if(!factorsResponse.ok)return json(res,503,{error:"Não foi possível consultar os fatores de autenticação."});
  const factors=await factorsResponse.json(),factor=(factors.totp||[]).find(f=>f.status==="verified");if(!factor)return json(res,403,{error:"Nenhum autenticador TOTP verificado foi encontrado."});
  const challengeResponse=await authFetch("factors/"+encodeURIComponent(factor.id)+"/challenge",{method:"POST",headers,body:"{}"});
  const challenge=await challengeResponse.json().catch(()=>({}));if(!challengeResponse.ok||!challenge.id)return json(res,503,{error:"Não foi possível iniciar o desafio TOTP."});
  if(body.action==="challenge")return json(res,200,{challengeId:challenge.id});
  if(body.action!=="verify")return json(res,400,{error:"Ação de autenticação inválida."});
  const code=String(body.code||"").trim();if(!/^\d{6,8}$/.test(code))return json(res,400,{error:"Código TOTP inválido."});
  const verifyResponse=await authFetch("factors/"+encodeURIComponent(factor.id)+"/verify",{method:"POST",headers,body:JSON.stringify({challenge_id:challenge.id,code})});
  const result=await verifyResponse.json().catch(()=>({}));if(!verifyResponse.ok||!result.access_token)return json(res,401,{error:"Código de segundo fator incorreto."});
  if(decodeJwt(result.access_token).aal!=="aal2")return json(res,403,{error:"O provedor não confirmou o nível de autenticação com segundo fator."});
  writeSession(res,sessionFromTokens(result));await clearLoginFailures(req);try{await audit(auth.user,"login_success",auth.user.email,{});}catch{}return json(res,200,{user:{email:auth.user.email}});
 }catch(error){return json(res,503,{error:error.message||"Falha no segundo fator."});}
}