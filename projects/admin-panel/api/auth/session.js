import {json,requireAdmin} from "../_lib.js";
export default async function handler(req,res){
 if(req.method!=="GET")return json(res,405,{error:"Método não permitido."});
 try{const auth=await requireAdmin(req,res,{allowPendingMfa:true});if(!auth)return json(res,200,{authenticated:false});if(auth.mfaPending)return json(res,200,{authenticated:false,mfaRequired:true});return json(res,200,{authenticated:true,user:{email:auth.user.email}});}
 catch{return json(res,503,{error:"Não foi possível validar a sessão."});}
}