import React, { useMemo, useState } from "react";
import { SafeAreaView, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import QRCode from "react-native-qrcode-svg";
import { StatusBar } from "expo-status-bar";

type Screen = "home" | "add" | "invite" | "settings";
type ChildDevice = { id: string; name: string; status: string; battery: string };

export default function App() {
  const [screen, setScreen] = useState<Screen>("home");
  const [devices, setDevices] = useState<ChildDevice[]>([]);
  const [childName, setChildName] = useState("");
  const [pin, setPin] = useState("");
  const [invite, setInvite] = useState("");
  const [showPin, setShowPin] = useState(false);
  const canContinue = childName.trim().length > 0 && /^\d{6}$/.test(pin);
  const invitePayload = useMemo(() => invite ? "apolloink://pair?invite=" + invite : "", [invite]);

  function createInvite() {
    if (!canContinue) return;
    const token = Math.random().toString(36).slice(2, 10).toUpperCase();
    setInvite(token);
    setScreen("invite");
  }

  function finishDemo() {
    setDevices(current => [...current, { id: invite, name: childName.trim(), status: "Aguardando conexão", battery: "—" }]);
    setChildName("");
    setPin("");
    setInvite("");
    setScreen("home");
  }

  return (
    <SafeAreaView style={s.page}>
      <StatusBar style="dark" />
      <View style={s.header}>
        <View><Text style={s.brand}>APOLLO INK</Text><Text style={s.headerTitle}>Guardian</Text></View>
        <View style={s.avatar}><Text style={s.avatarText}>AG</Text></View>
      </View>
      {screen === "home" && <ScrollView contentContainerStyle={s.content}>
        <Text style={s.eyebrow}>ÁREA DA FAMÍLIA</Text>
        <Text style={s.title}>Seus aparelhos</Text>
        <Text style={s.subtitle}>Acompanhe a bateria dos celulares conectados à sua família.</Text>
        {devices.length === 0 ? <View style={s.empty}>
          <View style={s.emptyIcon}><View style={s.phoneShape} /></View>
          <Text style={s.emptyTitle}>Nenhum celular adicionado</Text>
          <Text style={s.emptyText}>Adicione o primeiro aparelho para começar a configurar os alertas.</Text>
        </View> : devices.map(item => <View key={item.id} style={s.deviceCard}>
          <View style={s.deviceIcon}><View style={s.smallPhone} /></View>
          <View style={{flex:1}}><Text style={s.deviceName}>{item.name}</Text><Text style={s.deviceMeta}>{item.status}</Text></View>
          <Text style={s.battery}>{item.battery}</Text>
        </View>)}
        <TouchableOpacity accessibilityRole="button" style={s.primary} onPress={() => setScreen("add")}><Text style={s.primaryText}>Adicionar celular</Text></TouchableOpacity>
        <TouchableOpacity accessibilityRole="button" style={s.secondary} onPress={() => setScreen("settings")}><Text style={s.secondaryText}>Configurações</Text></TouchableOpacity>
        <Text style={s.footer}>Simples para a família. Transparente em todos os aparelhos.</Text>
      </ScrollView>}
      {screen === "add" && <ScrollView contentContainerStyle={s.content}>
        <TouchableOpacity onPress={() => setScreen("home")}><Text style={s.back}>Voltar</Text></TouchableOpacity>
        <Text style={s.eyebrow}>NOVO APARELHO</Text>
        <Text style={s.title}>Vamos conectar?</Text>
        <Text style={s.subtitle}>Dê um nome para identificar o celular e crie uma senha de responsável.</Text>
        <Text style={s.fieldLabel}>Nome do aparelho ou da pessoa</Text>
        <TextInput value={childName} onChangeText={setChildName} placeholder="Ex.: Celular do Pedro" placeholderTextColor="#8793A5" style={s.input} maxLength={32} />
        <Text style={s.fieldLabel}>Senha do responsável</Text>
        <TextInput value={pin} onChangeText={v => setPin(v.replace(/\D/g, "").slice(0,6))} placeholder="Crie uma senha de 6 números" placeholderTextColor="#8793A5" keyboardType="number-pad" secureTextEntry={!showPin} style={s.input} maxLength={6} />
        <TouchableOpacity onPress={() => setShowPin(!showPin)}><Text style={s.inlineAction}>{showPin ? "Ocultar senha" : "Mostrar senha"}</Text></TouchableOpacity>
        <View style={s.tip}><Text style={s.tipTitle}>Para que serve essa senha?</Text><Text style={s.tipText}>Ela será solicitada quando alguém tentar alterar as configurações do Apollo Device. Não use a senha de desbloqueio do seu celular.</Text></View>
        <TouchableOpacity accessibilityRole="button" disabled={!canContinue} style={[s.primary, !canContinue && s.disabled]} onPress={createInvite}><Text style={s.primaryText}>Criar convite com QR Code</Text></TouchableOpacity>
      </ScrollView>}
      {screen === "invite" && <ScrollView contentContainerStyle={s.content}>
        <TouchableOpacity onPress={() => setScreen("add")}><Text style={s.back}>Voltar</Text></TouchableOpacity>
        <Text style={s.eyebrow}>CONVITE DO APARELHO</Text>
        <Text style={s.title}>Leia este QR Code</Text>
        <Text style={s.subtitle}>No celular que será acompanhado, abra Apollo Device e escolha “Ler QR Code”.</Text>
        <View style={s.qrCard}><QRCode value={invitePayload} size={210} backgroundColor="#FFFFFF" color="#132238" /><Text style={s.qrCaption}>CONVITE DE CONFIGURAÇÃO</Text></View>
        <Text style={s.fieldLabel}>Senha do responsável</Text>
        <View style={s.pinDisplay}><Text style={s.pinText}>{pin.replace(/\d/g, "•")}</Text></View>
        <Text style={s.helper}>Você deverá informar essa mesma senha no Apollo Device.</Text>
        <View style={s.warning}><Text style={s.warningTitle}>Prévia de configuração</Text><Text style={s.warningText}>A interface e a leitura do QR estão sendo preparadas. O vínculo entre celulares e a sincronização ainda dependem do serviço seguro de conexão; este convite não adiciona um aparelho real.</Text></View>
        <TouchableOpacity style={s.primary} onPress={finishDemo}><Text style={s.primaryText}>Entendi</Text></TouchableOpacity>
      </ScrollView>}
      {screen === "settings" && <View style={s.content}>
        <TouchableOpacity onPress={() => setScreen("home")}><Text style={s.back}>Voltar</Text></TouchableOpacity>
        <Text style={s.eyebrow}>PREFERÊNCIAS</Text><Text style={s.title}>Configurações</Text>
        <View style={s.setting}><Text style={s.deviceName}>Alertas de bateria</Text><Text style={s.subtitle}>Avisos quando um aparelho conectado estiver com pouca bateria.</Text></View>
        <View style={s.setting}><Text style={s.deviceName}>Privacidade e segurança</Text><Text style={s.subtitle}>Cada aparelho deve mostrar quando está sendo acompanhado. O responsável precisa autorizar alterações.</Text></View>
      </View>}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  page:{flex:1,backgroundColor:"#F4F6FA"},header:{paddingHorizontal:24,paddingTop:18,paddingBottom:18,backgroundColor:"#FFFFFF",borderBottomWidth:1,borderBottomColor:"#E8ECF2",flexDirection:"row",justifyContent:"space-between",alignItems:"center"},
  brand:{fontSize:10,fontWeight:"800",letterSpacing:2.5,color:"#58749A"},headerTitle:{fontSize:23,fontWeight:"800",color:"#17263D",marginTop:3},avatar:{width:42,height:42,borderRadius:14,backgroundColor:"#E8EFF9",alignItems:"center",justifyContent:"center"},avatarText:{fontSize:13,fontWeight:"800",color:"#315D96"},
  content:{padding:24,paddingBottom:40},eyebrow:{fontSize:10,letterSpacing:2,fontWeight:"800",color:"#6C83A2",marginTop:18},title:{fontSize:29,fontWeight:"800",color:"#17263D",marginTop:8},subtitle:{fontSize:14,lineHeight:21,color:"#718096",marginTop:8,marginBottom:20},
  empty:{backgroundColor:"#FFFFFF",borderRadius:22,padding:24,alignItems:"center",borderWidth:1,borderColor:"#E8ECF2",marginTop:12},emptyIcon:{width:70,height:70,borderRadius:22,backgroundColor:"#EDF3FB",alignItems:"center",justifyContent:"center"},phoneShape:{width:25,height:39,borderWidth:2,borderColor:"#7292BC",borderRadius:6},emptyTitle:{fontSize:17,fontWeight:"800",color:"#24354D",marginTop:18},emptyText:{fontSize:13,lineHeight:19,color:"#7A8799",textAlign:"center",marginTop:7},
  primary:{height:54,backgroundColor:"#245DA8",borderRadius:15,alignItems:"center",justifyContent:"center",marginTop:22},primaryText:{fontSize:15,fontWeight:"800",color:"#FFFFFF"},secondary:{height:52,borderWidth:1,borderColor:"#D8E0EB",backgroundColor:"#FFFFFF",borderRadius:15,alignItems:"center",justifyContent:"center",marginTop:10},secondaryText:{fontSize:14,fontWeight:"700",color:"#38516F"},footer:{fontSize:11,color:"#98A3B2",textAlign:"center",marginTop:26},
  back:{fontSize:14,fontWeight:"700",color:"#3569A9",paddingVertical:8},fieldLabel:{fontSize:13,fontWeight:"800",color:"#344760",marginTop:18,marginBottom:8},input:{height:54,borderWidth:1,borderColor:"#DCE3EC",backgroundColor:"#FFFFFF",borderRadius:14,paddingHorizontal:16,fontSize:15,color:"#17263D"},inlineAction:{fontSize:12,fontWeight:"700",color:"#3269AC",textAlign:"right",marginTop:10},tip:{backgroundColor:"#EAF1FA",borderRadius:15,padding:16,marginTop:22},tipTitle:{fontSize:13,fontWeight:"800",color:"#294D79"},tipText:{fontSize:12,lineHeight:18,color:"#5F7188",marginTop:5},disabled:{opacity:0.4},
  qrCard:{alignSelf:"center",backgroundColor:"#FFFFFF",padding:20,borderRadius:22,marginTop:10,alignItems:"center",borderWidth:1,borderColor:"#E6EAF0"},qrCaption:{fontSize:9,letterSpacing:1.5,fontWeight:"800",color:"#7B8BA1",marginTop:14},pinDisplay:{backgroundColor:"#FFFFFF",borderRadius:14,borderWidth:1,borderColor:"#DCE3EC",height:54,justifyContent:"center",paddingHorizontal:18},pinText:{fontSize:23,letterSpacing:8,color:"#243D5D",fontWeight:"800"},helper:{fontSize:12,color:"#718096",marginTop:8},warning:{backgroundColor:"#FFF6E7",borderColor:"#F1D9AA",borderWidth:1,borderRadius:14,padding:15,marginTop:20},warningTitle:{fontSize:13,fontWeight:"800",color:"#805B20"},warningText:{fontSize:12,lineHeight:18,color:"#806C4C",marginTop:5},
  deviceCard:{flexDirection:"row",alignItems:"center",backgroundColor:"#FFFFFF",borderWidth:1,borderColor:"#E7ECF2",borderRadius:17,padding:15,marginTop:12},deviceIcon:{width:44,height:44,borderRadius:13,backgroundColor:"#EEF3F9",alignItems:"center",justifyContent:"center",marginRight:12},smallPhone:{width:16,height:27,borderWidth:1.7,borderColor:"#6D88AB",borderRadius:4},deviceName:{fontSize:15,fontWeight:"800",color:"#24354D"},deviceMeta:{fontSize:12,color:"#8491A2",marginTop:4},battery:{fontSize:14,fontWeight:"800",color:"#8B96A5"},setting:{backgroundColor:"#FFFFFF",borderWidth:1,borderColor:"#E7ECF2",borderRadius:16,padding:17,marginTop:14}
});
