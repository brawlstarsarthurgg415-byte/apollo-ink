import React, { useState } from "react";
import { SafeAreaView, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { StatusBar } from "expo-status-bar";

export default function App() {
  const [monitoring, setMonitoring] = useState(true);
  const [alerts, setAlerts] = useState(true);
  return (
    <SafeAreaView style={styles.page}>
      <StatusBar style="light" />
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.brand}>APOLLO INK</Text>
        <Text style={styles.title}>Apollo Guardian</Text>
        <Text style={styles.muted}>Painel do responsável</Text>
        <View style={styles.card}>
          <View style={styles.top}><Text style={styles.cardTitle}>Dispositivo acompanhado</Text><Text style={styles.tag}>DEMO</Text></View>
          <Text style={styles.device}>Samsung Galaxy A32</Text>
          <Text style={styles.percent}>—%</Text>
          <Text style={styles.muted}>Aguardando pareamento aprovado pelo outro aparelho</Text>
        </View>
        <Text style={styles.section}>CONTROLES</Text>
        <View style={styles.row}><View style={{ flex: 1 }}><Text style={styles.item}>Monitoramento</Text><Text style={styles.muted}>Pausar ou retomar o acompanhamento</Text></View><Switch value={monitoring} onValueChange={setMonitoring} /></View>
        <View style={styles.row}><View style={{ flex: 1 }}><Text style={styles.item}>Alertas de bateria baixa</Text><Text style={styles.muted}>Notificações para o responsável</Text></View><Switch value={alerts} onValueChange={setAlerts} /></View>
        <View style={styles.info}><Text style={styles.infoTitle}>Pareamento seguro</Text><Text style={styles.muted}>O Apollo Device precisará aprovar o pareamento. A conexão remota será implementada na próxima etapa.</Text></View>
        <View style={styles.info}><Text style={styles.infoTitle}>Controles autorizados</Text><Text style={styles.muted}>Restrições de apps exigem provisionamento oficial e consentimento no aparelho. Esta versão não bloqueia nem interfere no telefone.</Text></View>
      </ScrollView>
    </SafeAreaView>
  );
}
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: "#080D18" }, content: { padding: 24, paddingTop: 36, paddingBottom: 40 },
  brand: { color: "#68A8FF", letterSpacing: 4, fontWeight: "800", fontSize: 13 }, title: { color: "#F4F7FF", fontSize: 30, fontWeight: "800", marginTop: 10 }, muted: { color: "#8996AD", fontSize: 13, lineHeight: 19, marginTop: 5 },
  card: { backgroundColor: "#111C30", borderColor: "#263B5C", borderWidth: 1, borderRadius: 22, padding: 20, marginTop: 28 }, top: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" }, cardTitle: { color: "#DCE8FA", fontWeight: "700", fontSize: 14 }, tag: { color: "#AFC7E8", backgroundColor: "#28354B", paddingHorizontal: 10, paddingVertical: 5, borderRadius: 20, fontSize: 10, fontWeight: "800" },
  device: { color: "#F4F7FF", fontSize: 18, fontWeight: "700", marginTop: 24 }, percent: { color: "#65A5FF", fontSize: 54, fontWeight: "800", marginTop: 8 }, section: { color: "#6D88AC", letterSpacing: 2, fontSize: 11, fontWeight: "800", marginTop: 30, marginBottom: 10 },
  row: { flexDirection: "row", alignItems: "center", backgroundColor: "#111C30", borderRadius: 18, padding: 16, marginTop: 10 }, item: { color: "#F4F7FF", fontSize: 14, fontWeight: "700" }, info: { backgroundColor: "#0D1728", borderRadius: 16, borderWidth: 1, borderColor: "#1D2C43", padding: 16, marginTop: 16 }, infoTitle: { color: "#9CC5FF", fontWeight: "700", fontSize: 14 }
});
