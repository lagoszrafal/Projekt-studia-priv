import { useCallback, useMemo, useState } from 'react';
import { Animated, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import type { VaultEntry } from '@/types/VaultEntry';
import type { SwipeAction, SwipeDirection } from '@/types/Settings';
import { useTheme } from '@/theme/theme';

const ACTION_SLOT_WIDTH = 92;
const SWIPE_TRIGGER_THRESHOLD = 72;

const ACTION_LABELS: Record<SwipeAction, string> = {
  delete: 'Usuń',
  edit: 'Edytuj',
  copy: 'Kopiuj',
  favorite: 'Ulubione',
};

type CredentialRowProps = {
  entry: VaultEntry;
  leftAction: SwipeAction;
  rightAction: SwipeAction;
  onPress: () => void;
  onSwipe: (entry: VaultEntry, direction: SwipeDirection) => void;
};

export function CredentialRow({
  entry,
  leftAction,
  rightAction,
  onPress,
  onSwipe,
}: CredentialRowProps) {
  const { colors, radii, spacing, typography } = useTheme();
  const [translateX] = useState(() => new Animated.Value(0));
  const animateBack = useCallback(() => {
    Animated.spring(translateX, {
      toValue: 0,
      useNativeDriver: true,
      speed: 24,
      bounciness: 4,
    }).start();
  }, [translateX]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_event, gesture) =>
          Math.abs(gesture.dx) > 10 && Math.abs(gesture.dx) > Math.abs(gesture.dy),
        onMoveShouldSetPanResponderCapture: (_event, gesture) =>
          Math.abs(gesture.dx) > 10 && Math.abs(gesture.dx) > Math.abs(gesture.dy),
        onPanResponderMove: (_event, gesture) => {
          const clamped = Math.max(-ACTION_SLOT_WIDTH, Math.min(ACTION_SLOT_WIDTH, gesture.dx));
          translateX.setValue(clamped);
        },
        onPanResponderTerminationRequest: () => false,
        onPanResponderRelease: (_event, gesture) => {
          animateBack();
          if (Math.abs(gesture.dx) >= SWIPE_TRIGGER_THRESHOLD) {
            onSwipe(entry, gesture.dx < 0 ? 'left' : 'right');
          }
        },
        onPanResponderTerminate: animateBack,
      }),
    [animateBack, entry, onSwipe, translateX],
  );

  // Przesunięcie w prawo -> odsłania wizualną informację o akcji dla kierunku 'right'
  const rightSwipeBadgeOpacity = translateX.interpolate({
    inputRange: [0, 20, ACTION_SLOT_WIDTH],
    outputRange: [0, 0.75, 1],
    extrapolate: 'clamp',
  });

  // Przesunięcie w lewo -> odsłania wizualną informację o akcji dla kierunku 'left'
  const leftSwipeBadgeOpacity = translateX.interpolate({
    inputRange: [-ACTION_SLOT_WIDTH, -20, 0],
    outputRange: [1, 0.75, 0],
    extrapolate: 'clamp',
  });

  return (
    <View style={[styles.container, { borderRadius: radii.md }]}>
      <Animated.View
        pointerEvents="none"
        style={[
          styles.actionSlot,
          styles.leftActionSlot,
          { opacity: rightSwipeBadgeOpacity, paddingHorizontal: spacing.xs },
        ]}
      >
        <View
          style={[
            styles.visualBadge,
            {
              borderRadius: radii.sm,
              backgroundColor: rightAction === 'delete' ? colors.danger : colors.accent,
            },
          ]}
        >
          <Text numberOfLines={1} style={[typography.caption, styles.badgeLabel, { color: '#FFFFFF' }]}>
            {ACTION_LABELS[rightAction]}
          </Text>
        </View>
      </Animated.View>

      <Animated.View
        pointerEvents="none"
        style={[
          styles.actionSlot,
          styles.rightActionSlot,
          { opacity: leftSwipeBadgeOpacity, paddingHorizontal: spacing.xs },
        ]}
      >
        <View
          style={[
            styles.visualBadge,
            {
              borderRadius: radii.sm,
              backgroundColor: leftAction === 'delete' ? colors.danger : colors.accent,
            },
          ]}
        >
          <Text numberOfLines={1} style={[typography.caption, styles.badgeLabel, { color: '#FFFFFF' }]}>
            {ACTION_LABELS[leftAction]}
          </Text>
        </View>
      </Animated.View>

      <Animated.View {...panResponder.panHandlers} style={{ transform: [{ translateX }] }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Otwórz ${entry.name}`}
          accessibilityHint={`Przesunięcie w lewo wykonuje akcję: ${ACTION_LABELS[leftAction]}. Przesunięcie w prawo wykonuje akcję: ${ACTION_LABELS[rightAction]}.`}
          onPress={onPress}
          style={({ pressed }) => [
            styles.row,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              borderRadius: radii.md,
              padding: spacing.md,
              opacity: pressed ? 0.75 : 1,
            },
          ]}
        >
          <View style={[styles.monogram, { backgroundColor: colors.accentMuted, borderRadius: radii.sm }]}>
            <Text style={[typography.label, { color: colors.accent }]}>{entry.name.slice(0, 1).toUpperCase()}</Text>
          </View>
          <View style={styles.text}>
            <Text numberOfLines={1} style={[typography.label, { color: colors.textPrimary }]}>{entry.name}</Text>
            <Text numberOfLines={1} style={[typography.caption, { color: colors.textSecondary }]}>
              {entry.username || 'Bez nazwy użytkownika'}
            </Text>
          </View>
          {entry.favorite ? <MaterialCommunityIcons accessibilityLabel="Ulubione" name="star" color={colors.accent} size={22} /> : null}
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'relative',
    overflow: 'hidden',
  },
  actionSlot: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: ACTION_SLOT_WIDTH,
    justifyContent: 'center',
    alignItems: 'center',
  },
  leftActionSlot: {
    left: 0,
  },
  rightActionSlot: {
    right: 0,
  },
  visualBadge: {
    paddingVertical: 8,
    paddingHorizontal: 10,
    minWidth: 72,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeLabel: {
    fontWeight: '600',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    gap: 12,
  },
  monogram: {
    width: 42,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    flex: 1,
    gap: 2,
  },
});