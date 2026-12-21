import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, ScrollView, TextInput, View } from 'react-native';
import { NotificationPrompt } from '../../src/features/NotificationPrompt';
import { TabScreen } from '../../src/features/TabScreen';
import { useMyRooms, useRoomViews, type RoomView } from '../../src/features/rooms';
import { errorText } from '../../src/lib/format';
import { AppText, Card, EmptyState, ErrorState, PendingBadge, ScreenHeader, Skeleton, StatusChip } from '../../src/ui';
import { radius, space, useTheme, useThemedStyles, type Palette } from '../../src/ui/theme';

type StatusFilter = 'all' | 'due' | 'done' | 'overdue';

const styleFactory = (c: Palette) => ({
  search: { flexDirection: 'row', alignItems: 'center', gap: space.sm, backgroundColor: c.surface, borderRadius: radius.md, borderWidth: 1, borderColor: c.line, paddingHorizontal: space.md, minHeight: 46 },
  searchInput: { flex: 1, fontSize: 15, color: c.ink, paddingVertical: 10 },
  pill: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: radius.pill, backgroundColor: c.surface, borderWidth: 1, borderColor: c.line },
  pillActive: { backgroundColor: c.ink, borderColor: c.ink },
} as const);

function FilterPill({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  const s = useThemedStyles(styleFactory);
  return (
    <Pressable onPress={onPress} accessibilityRole="tab" accessibilityState={{ selected: active }} style={[s.pill, active && s.pillActive]}>
      <AppText variant="small" color={active ? colors.bg : colors.muted} style={{ fontWeight: '600' }}>{label}</AppText>
    </Pressable>
  );
}

function RoomCard({ room }: { room: RoomView }) {
  const { colors } = useTheme();
  const bar = { due: colors.warn, done: colors.success, overdue: colors.danger }[room.shownStatus];
  return (
    <Card onPress={() => router.push({ pathname: '/room/[roomId]', params: { roomId: room.room_id } })} style={{ flexDirection: 'row', padding: 0, overflow: 'hidden' }} accessibilityLabel={`${room.room_name}, floor ${room.floor}, ${room.shownStatus}. Open details`}>
      <View style={{ width: 5, backgroundColor: bar }} />
      <View style={{ flex: 1, padding: space.lg, gap: space.sm }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: space.sm }}>
          <View style={{ flex: 1 }}>
            <AppText variant="subheading" color={colors.ink} numberOfLines={1}>{room.room_name}</AppText>
            <AppText variant="small" color={colors.muted}>Floor {room.floor}</AppText>
          </View>
          <StatusChip status={room.shownStatus} />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Ionicons name="time-outline" size={15} color={colors.muted} />
            <AppText variant="small" color={colors.muted}>{room.window_start} – {room.window_end}</AppText>
          </View>
          {room.pending ? <PendingBadge failed={room.pending.scan_state === 'rejected' || room.pending.photo_state === 'failed'} /> : <Ionicons name="chevron-forward" size={16} color={colors.faint} />}
        </View>
      </View>
    </Card>
  );
}

export default function RoomsScreen() {
  const { colors } = useTheme();
  const s = useThemedStyles(styleFactory);
  const q = useMyRooms();
  const rooms = useRoomViews(q.data);
  const [search, setSearch] = useState('');
  const [floor, setFloor] = useState<number | 'all'>('all');
  const [status, setStatus] = useState<StatusFilter>('all');

  const floors = useMemo(() => [...new Set(rooms.map((r) => r.floor))].sort((a, b) => a - b), [rooms]);
  const filtered = useMemo(() => rooms.filter((r) => (floor === 'all' || r.floor === floor) && (status === 'all' || r.shownStatus === status) && r.room_name.toLowerCase().includes(search.trim().toLowerCase())), [rooms, floor, status, search]);
  const done = rooms.filter((r) => r.shownStatus === 'done').length;
  const today = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <TabScreen>
      <NotificationPrompt />
      <ScreenHeader title="Today's rooms" subtitle={q.data ? `${today} · ${done} of ${rooms.length} done` : today} />
      <View style={{ paddingHorizontal: space.lg, gap: space.md, paddingBottom: space.sm }}>
        <View style={s.search}>
          <Ionicons name="search" size={18} color={colors.faint} />
          <TextInput value={search} onChangeText={setSearch} placeholder="Search rooms" placeholderTextColor={colors.faint} style={s.searchInput} accessibilityLabel="Search rooms" returnKeyType="search" clearButtonMode="never" autoCorrect={false} selectionColor={colors.brand} />
          {search ? <Pressable onPress={() => setSearch('')} accessibilityLabel="Clear search"><Ionicons name="close-circle" size={18} color={colors.faint} /></Pressable> : null}
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }} accessibilityRole="tablist" keyboardShouldPersistTaps="handled">
          <FilterPill label="All floors" active={floor === 'all'} onPress={() => setFloor('all')} />
          {floors.map((f) => <FilterPill key={f} label={`Floor ${f}`} active={floor === f} onPress={() => setFloor(f)} />)}
        </ScrollView>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }} accessibilityRole="tablist" keyboardShouldPersistTaps="handled">
          {(['all', 'due', 'overdue', 'done'] as const).map((st) => <FilterPill key={st} label={st === 'all' ? 'Any status' : st[0]!.toUpperCase() + st.slice(1)} active={status === st} onPress={() => setStatus(st)} />)}
        </ScrollView>
      </View>

      {q.isPending ? (
        <View style={{ padding: space.lg, gap: space.md }}>{[0, 1, 2, 3].map((i) => <Card key={i} style={{ gap: space.sm }}><Skeleton width="55%" height={18} /><Skeleton width="30%" /><Skeleton width="40%" /></Card>)}</View>
      ) : q.isError && !q.data ? (
        <ErrorState message={errorText(q.error)} onRetry={() => void q.refetch()} />
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(r) => `${r.schedule_id}-${r.date}`}
          renderItem={({ item }) => <RoomCard room={item} />}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ padding: space.lg, paddingTop: space.sm, gap: space.md, flexGrow: 1 }}
          refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={colors.brand} colors={[colors.brand]} />}
          ListEmptyComponent={rooms.length === 0
            ? <EmptyState icon="calendar-outline" title="No rooms assigned today" message="When an admin schedules a room for you, it shows up here. Pull down to refresh." />
            : <EmptyState icon="search-outline" title="No rooms match" message="Try another floor, status or search." />}
          ListHeaderComponent={q.isError ? <AppText variant="small" color={colors.danger} style={{ marginBottom: space.sm }}>{"Showing saved data - couldn't refresh."}</AppText> : undefined}
        />
      )}
    </TabScreen>
  );
}
