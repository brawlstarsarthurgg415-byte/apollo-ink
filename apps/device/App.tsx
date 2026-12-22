import React, { useEffect, useState } from "react";
import { SafeAreaView, StyleSheet, Switch, Text, View } from "react-native";
import * as Battery from "expo-battery";
import * as Notifications from "expo-notifications";
import { StatusBar } from "expo-status-bar";

const LOW_BATTERY_LIMIT = 20;

export default function App() {
  const [level, setLevel] = useState<number | null>(null);
  const [charging, setCharging] = useState(false);
  const [alerts, setAlerts] = useState(true);
  const [alertSent, setAlertSent] = useState(false);

  useEffect(() => {
    let levelListener: { remove: () => void } | undefined;
    let stateListener: { remove: () => void } | undefined;
    let active = true;
    async function start() {
      const permission = await Notifications.requestPermissionsAsync();
      const initialLevel = await Battery.getBatteryLevelAsync();
      const initialState = await Battery.getBatteryStateAsync();
      if (!active) return;
      setLevel(initialLevel >= 0 ? Math.round(initialLevel * 100) : null);
      setCharging(initialState === Battery.BatteryState.CHARGING || initialState === Battery.BatteryState.FULL);
      levelListener = Battery.addBatteryLevelListener(({ batteryLevel }) => {
        const percent = batteryLevel >= 0 ? Math.round(batteryLevel * 100) : null;
        setLevel(percent);
        if (alerts && permission.granted && percent !== null && percent > LOW_BATTERY_LIMIT) setAlertSent(false);
        if (alerts && permission.granted && percent !== null && percent <= LOW_BATTERY_LIMIT && !alertSent) {
          setAlertSent(true);
          Notifications.scheduleNotificationAsync({
            content: { title: "Apollo Ink — bateria baixa", body: "Coloque o celular para carregar!", sound: true },
            trigger: null
          }).catch(() => undefined);
        }
      });
      stateListener = Battery.addBatteryStateListener(({ batteryState }) => {
        setCharging(batteryState === Battery.BatteryState.CHARGING || batteryState === Battery.BatteryState.FULL);
      });
    }
    start().catch(() => undefined);
    return () => { active = false; levelListener?.remove(); stateListener?.remove(); };
  }, [alerts, alertSent]);

  return (
    <SafeAreaView style={styles.page}>
      <StatusBar style="light" />
      <Text style={styles.brand}>APOLLO INK</Text>
      <Text style={styles.title}>Apollo Device</Text>
      <Text style={styles.muted}>Monitoramento neste aparelho</Text>
      <View style={styles.card}>
        <Text style={styles.label}>BATERIA</Text>
        <Text style={styles.percent}>{level === null ? "—" : level + "%"}</Text>
        <Text style={styles.status}>{charging ? "Carregando" : "Não está carregando"}</Text>
      </View>
      <View style={styles.row}>
        <View style={{ flex: 1 }}>
          <Text style={styles.item}>Lembretes de bateria baixa</Text>
          <Text style={styles.muted}>Avisar em {LOW_BATTERY_LIMIT}% ou menos</Text>
        </View>
        <Switch value={alerts} onValueChange={setAlerts} />
      </View>
      <Text style={styles.note}>Protótipo inicial: alertas locais enquanto o sistema permite a execução. O pareamento remoto com Apollo Guardian ainda será desenvolvido. Você pode pausar os lembretes nesta tela.</Text>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: "#080D18", padding: 24, justifyContent: "center" },
  brand: { color: "#68A8FF", letterSpacing: 4, fontWeight: "800", fontSize: 13 },
  title: { color: "#F4F7FF", fontSize: 30, fontWeight: "800", marginTop: 10 },
  muted: { color: "#8996AD", fontSize: 13, marginTop: 6 },
  card: { backgroundColor: "#111C30", borderColor: "#263B5C", borderWidth: 1, borderRadius: 22, padding: 24, marginTop: 32, alignItems: "center" },
  label: { color: "#8EA8CC", fontSize: 11, letterSpacing: 2, fontWeight: "700" },
  percent: { color: "#65A5FF", fontSize: 64, fontWeight: "800", marginVertical: 8 },
  status: { color: "#D7E4F7", fontSize: 14 },
  row: { flexDirection: "row", alignItems: "center", backgroundColor: "#111C30", borderRadius: 18, padding: 18, marginTop: 18 },
  item: { color: "#F4F7FF", fontSize: 15, fontWeight: "700" },
  note: { color: "#8996AD", lineHeight: 20, fontSize: 12, marginTop: 24 }
});
