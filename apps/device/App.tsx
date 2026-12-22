import React, { useEffect, useState } from "react";
import { SafeAreaView, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as Battery from "expo-battery";
import * as Notifications from "expo-notifications";
import { StatusBar } from "expo-status-bar";

type Screen = "home" | "scan" | "pin" | "settings-pin" | "settings";
const LOW_BATTERY_LIMIT = 20;

export default function App() {
  const [screen,setScreen]=useState<Screen>("home");
  const [level,setLevel]=useState<number|null>(null);
  const [charging,setCharging]=useState(false);
  const [permission,requestPermission]=useCameraPermissions();
  const [scanned,setScanned]=useState(false);
  const [invite,setInvite]=useState("");
  const [pin,setPin]=useState("");
  const [settingsPin,setSettingsPin]=useState("");
  const [message,setMessage]=useState("");

  useEffect(()=>{
    let levelListener: {remove:()=>void}|undefined;
    let stateListener: {remove:()=>void}|undefined;
    let active=true;
    async function start(){
      const notificationPermission=await Notifications.requestPermissionsAsync();
      const initialLevel=await Battery.getBatteryLevelAsync();
      const initialState=await Battery.getBatteryStateAsync();
      if(!active)return;
      setLevel(initialLevel>=0?Math.round(initialLevel*100):null);
      setCharging(initialState===Battery.BatteryState.CHARGING||initialState===Battery.BatteryState.FULL);
      levelListener=Battery.addBatteryLevelListener(({batteryLevel})=>{
        const percent=batteryLevel>=0?Math.round(batteryLevel*100):null;
        setLevel(percent);
        if(notificationPermission.granted&&percent!==null&&percent<=LOW_BATTERY_LIMIT){
          Notifications.scheduleNotificationAsync({content:{title:"Apollo Device",body:"A bateria está baixa. Coloque o celular para carregar.",sound:true},trigger:null}).catch(()=>undefined);
        }
      });
      stateListener=Battery.addBatteryStateListener(({batteryState})=>setCharging(batteryState===Battery.BatteryState.CHARGING||batteryState===Battery.BatteryState.FULL));
    }
    start().catch(()=>undefined);
    return()=>{active=false;levelListener?.remove();stateListener?.remove();};
  },[]);

  async function openScanner(){
    if(!permission?.granted){const result=await requestPermission();if(!result.granted)return;}
    setScanned(false);setMessage("");setScreen("scan");
  }
  function onBarcode({data}:{data:string}){
    if(scanned)return;
    const match=data.match(/invite=([A-Z0-9]+)/i);
    if(match){setScanned(true);setInvite(match[1]);setScreen("pin");}
    else{setMessage("Este QR Code não é um convite Apollo Ink.");}
  }
  function submitPin(){
    if(!/^\d{6}$/.test(pin))return;
    setMessage("Convite reconhecido. O vínculo seguro entre os aparelhos ainda precisa ser ativado pelo serviço Apollo Ink.");
  }

  return <SafeAreaView style={s.page}>
    <StatusBar style="dark"/>
    <View style={s.header}><View><Text style={s.brand}>APOLLO INK</Text><Text style={s.headerTitle}>Device</Text></View><View style={s.statusDot}/></View>
    {screen==="home"&&<ScrollView contentContainerStyle={s.content}>
      <Text style={s.eyebrow}>ESTE APARELHO</Text><Text style={s.title}>Tudo em ordem?</Text><Text style={s.subtitle}>Veja a bateria e conecte este celular ao responsável.</Text>
      <View style={s.batteryCard}><Text style={s.cardLabel}>NÍVEL DA BATERIA</Text><Text style={s.percent}>{level===null?"—":level+"%"}</Text><Text style={s.charge}>{charging?"Carregando":"Não está carregando"}</Text><View style={s.track}><View style={[s.fill,{width:(level??0)+"%"}]}/></View></View>
      <TouchableOpacity style={s.primary} onPress={openScanner}><Text style={s.primaryText}>Conectar ao responsável</Text></TouchableOpacity>
      <TouchableOpacity style={s.secondary} onPress={()=>{setSettingsPin("");setMessage("");setScreen("settings-pin");}}><Text style={s.secondaryText}>Configurações</Text></TouchableOpacity>
      <View style={s.info}><Text style={s.infoTitle}>Lembrete de bateria</Text><Text style={s.infoText}>Quando a bateria estiver em 20% ou menos, este aparelho poderá mostrar um aviso para carregar.</Text></View>
    </ScrollView>}
    {screen==="scan"&&<View style={s.content}>
      <TouchableOpacity onPress={()=>setScreen("home")}><Text style={s.back}>Voltar</Text></TouchableOpacity>
      <Text style={s.eyebrow}>CONECTAR APARELHO</Text><Text style={s.title}>Leia o QR Code</Text><Text style={s.subtitle}>Aponte a câmera para o convite exibido no Apollo Guardian.</Text>
      <View style={s.cameraFrame}><CameraView style={StyleSheet.absoluteFillObject} facing="back" barcodeScannerSettings={{barcodeTypes:["qr"]}} onBarcodeScanned={onBarcode}/></View>
      {message!==""&&<Text style={s.error}>{message}</Text>}
      <Text style={s.helper}>A leitura só identifica o convite. Nenhuma conexão é feita sem aprovação.</Text>
    </View>}
    {screen==="pin"&&<ScrollView contentContainerStyle={s.content}>
      <TouchableOpacity onPress={()=>setScreen("home")}><Text style={s.back}>Cancelar</Text></TouchableOpacity>
      <Text style={s.eyebrow}>AUTORIZAÇÃO DO RESPONSÁVEL</Text><Text style={s.title}>Digite a senha</Text><Text style={s.subtitle}>Peça ao responsável a senha de 6 números criada no Apollo Guardian.</Text>
      <Text style={s.fieldLabel}>Senha do responsável</Text><TextInput value={pin} onChangeText={v=>setPin(v.replace(/\D/g,"").slice(0,6))} keyboardType="number-pad" secureTextEntry maxLength={6} placeholder="6 números" placeholderTextColor="#8995A5" style={s.input}/>
      <View style={s.info}><Text style={s.infoTitle}>Convite identificado</Text><Text style={s.infoText}>Código: {invite}</Text></View>
      <TouchableOpacity style={[s.primary,pin.length!==6&&s.disabled]} disabled={pin.length!==6} onPress={submitPin}><Text style={s.primaryText}>Continuar</Text></TouchableOpacity>
      {message!==""&&<View style={s.warning}><Text style={s.warningText}>{message}</Text></View>}
    </ScrollView>}
    {screen==="settings-pin"&&<ScrollView contentContainerStyle={s.content}><TouchableOpacity onPress={()=>setScreen("home")}><Text style={s.back}>Voltar</Text></TouchableOpacity><Text style={s.eyebrow}>ÁREA PROTEGIDA</Text><Text style={s.title}>Senha do responsável</Text><Text style={s.subtitle}>Para abrir as configurações deste aparelho, digite a senha criada no Apollo Guardian.</Text><Text style={s.fieldLabel}>Senha de 6 números</Text><TextInput value={settingsPin} onChangeText={v=>setSettingsPin(v.replace(/\\D/g,"").slice(0,6))} keyboardType="number-pad" secureTextEntry maxLength={6} placeholder="Digite a senha" placeholderTextColor="#8995A5" style={s.input}/><TouchableOpacity style={[s.primary,settingsPin.length!==6&&s.disabled]} disabled={settingsPin.length!==6} onPress={()=>setMessage("A senha ainda não pode ser validada: primeiro é necessário concluir o vínculo seguro com o Apollo Guardian.")}><Text style={s.primaryText}>Desbloquear configurações</Text></TouchableOpacity>{message!==""&&<View style={s.warning}><Text style={s.warningText}>{message}</Text></View>}</ScrollView>}
  </SafeAreaView>;
}
const s=StyleSheet.create({
 page:{flex:1,backgroundColor:"#F4F6FA"},header:{paddingHorizontal:24,paddingTop:18,paddingBottom:18,backgroundColor:"#FFFFFF",borderBottomWidth:1,borderBottomColor:"#E8ECF2",flexDirection:"row",justifyContent:"space-between",alignItems:"center"},brand:{fontSize:10,fontWeight:"800",letterSpacing:2.5,color:"#58749A"},headerTitle:{fontSize:23,fontWeight:"800",color:"#17263D",marginTop:3},statusDot:{width:10,height:10,borderRadius:5,backgroundColor:"#B7C4D4"},
 content:{padding:24,paddingBottom:40},eyebrow:{fontSize:10,letterSpacing:2,fontWeight:"800",color:"#6C83A2",marginTop:18},title:{fontSize:29,fontWeight:"800",color:"#17263D",marginTop:8},subtitle:{fontSize:14,lineHeight:21,color:"#718096",marginTop:8,marginBottom:20},
 batteryCard:{backgroundColor:"#FFFFFF",borderRadius:22,borderWidth:1,borderColor:"#E6EBF2",padding:24,alignItems:"center",marginTop:10},cardLabel:{fontSize:10,fontWeight:"800",letterSpacing:2,color:"#8291A5"},percent:{fontSize:62,fontWeight:"800",color:"#245DA8",marginTop:10},charge:{fontSize:14,color:"#718096",marginTop:2},track:{height:8,width:"100%",backgroundColor:"#E9EEF5",borderRadius:8,marginTop:24,overflow:"hidden"},fill:{height:8,backgroundColor:"#3C83C9",borderRadius:8},
 primary:{height:54,backgroundColor:"#245DA8",borderRadius:15,alignItems:"center",justifyContent:"center",marginTop:22},primaryText:{fontSize:15,fontWeight:"800",color:"#FFFFFF"},secondary:{height:52,borderWidth:1,borderColor:"#D8E0EB",backgroundColor:"#FFFFFF",borderRadius:15,alignItems:"center",justifyContent:"center",marginTop:10},secondaryText:{fontSize:14,fontWeight:"700",color:"#38516F"},
 info:{backgroundColor:"#EAF1FA",borderRadius:16,padding:17,marginTop:20},infoTitle:{fontSize:14,fontWeight:"800",color:"#294D79"},infoText:{fontSize:12,lineHeight:19,color:"#5F7188",marginTop:5},back:{fontSize:14,fontWeight:"700",color:"#3569A9",paddingVertical:8},cameraFrame:{height:330,backgroundColor:"#17263D",borderRadius:20,overflow:"hidden",marginTop:12},helper:{fontSize:12,lineHeight:18,color:"#7A8799",textAlign:"center",marginTop:16},fieldLabel:{fontSize:13,fontWeight:"800",color:"#344760",marginTop:18,marginBottom:8},input:{height:56,borderWidth:1,borderColor:"#DCE3EC",backgroundColor:"#FFFFFF",borderRadius:14,paddingHorizontal:16,fontSize:18,letterSpacing:5,color:"#17263D"},disabled:{opacity:0.4},warning:{backgroundColor:"#FFF6E7",borderColor:"#F1D9AA",borderWidth:1,borderRadius:14,padding:15,marginTop:16},warningText:{fontSize:12,lineHeight:18,color:"#806C4C"},error:{fontSize:12,color:"#B34C4C",marginTop:12}
});
