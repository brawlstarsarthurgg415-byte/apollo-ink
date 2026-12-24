import {json,clearSessionCookie,requireSameOrigin,requireAdmin,authFetch} from "../_lib.js";
export default async function handler(req,res){
 if(req.method!=="POST")return json(res,405,{error:"Método não permitido."});
 if(!requireSameOrigin(req,res))return;
 try{const auth=await requireAdmin(req,res,{allowPendingMfa:true});if(auth?.session?.accessToken)await authFetch("logout",{method:"POST",headers:{authorization:"Bearer "+auth.session.accessToken}});}catch{}
 res.setHeader("Set-Cookie",clearSessionCookie());return json(res,200,{ok:true});
}