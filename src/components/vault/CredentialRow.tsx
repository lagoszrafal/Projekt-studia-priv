import { useMemo, useState } from 'react';
import { Animated, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import type { VaultEntry } from '@/types/VaultEntry';
import type { SwipeDirection } from '@/types/Settings';
import { useTheme } from '@/theme/theme';

const SWIPE_THRESHOLD = 72;

export function CredentialRow({ entry, onPress, onSwipe }: { entry: VaultEntry; onPress: () => void; onSwipe: (direction: SwipeDirection) => void }) {
  const { colors, radii, spacing, typography } = useTheme();
  const [translateX] = useState(() => new Animated.Value(0));
  const panResponder = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_event, gesture) => Math.abs(gesture.dx) > 10 && Math.abs(gesture.dx) > Math.abs(gesture.dy),
    onMoveShouldSetPanResponderCapture: (_event, gesture) => Math.abs(gesture.dx) > 10 && Math.abs(gesture.dx) > Math.abs(gesture.dy),
    onPanResponderMove: (_event, gesture) => translateX.setValue(gesture.dx),
    onPanResponderTerminationRequest: () => false,
    onPanResponderRelease: (_event, gesture) => {
      Animated.spring(translateX, { toValue: 0, useNativeDriver: true, speed: 24, bounciness: 4 }).start();
      if (Math.abs(gesture.dx) >= SWIPE_THRESHOLD) onSwipe(gesture.dx < 0 ? 'left' : 'right');
    },
    onPanResponderTerminate: () => {
      Animated.spring(translateX, { toValue: 0, useNativeDriver: true, speed: 24, bounciness: 4 }).start();
    },
  }), [onSwipe, translateX]);
  return <Animated.View {...panResponder.panHandlers} style={{ transform: [{ translateX }] }}>
    <Pressable accessibilityRole="button" accessibilityLabel={`Otwórz ${entry.name}`} accessibilityHint="Możesz przesunąć wpis w lewo lub w prawo, aby wykonać skonfigurowaną akcję." onPress={onPress} style={({ pressed }) => [styles.row, { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radii.md, padding: spacing.md, opacity: pressed ? 0.75 : 1 }]}>
      <View style={[styles.monogram, { backgroundColor: colors.accentMuted, borderRadius: radii.sm }]}><Text style={[typography.label, { color: colors.accent }]}>{entry.name.slice(0, 1).toUpperCase()}</Text></View>
      <View style={styles.text}><Text numberOfLines={1} style={[typography.label, { color: colors.textPrimary }]}>{entry.name}</Text><Text numberOfLines={1} style={[typography.caption, { color: colors.textSecondary }]}>{entry.username || 'Bez nazwy użytkownika'}</Text></View>
      {entry.favorite ? <MaterialCommunityIcons accessibilityLabel="Ulubione" name="star" color={colors.accent} size={22} /> : null}
    </Pressable>
  </Animated.View>;
}
const styles = StyleSheet.create({ row: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, gap: 12 }, monogram: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center' }, text: { flex: 1, gap: 2 } });
