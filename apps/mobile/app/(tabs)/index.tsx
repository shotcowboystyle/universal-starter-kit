import type { Board } from '@repo/store';
import { Text, View, useTheme } from '@tamagui/core';
import { Image } from 'expo-image';
import { Link, Stack } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RefreshControl, ScrollView, Pressable } from 'react-native';

import { BoardCard } from '@/components/board-card';
import { useBoards } from '@/hooks/use-boards';
import { BOARD_FILTERS, boardsViewState, visibleBoards } from '@/lib/board-view';
import type { BoardFilter, BoardsViewState } from '@/lib/board-view';

type Theme = ReturnType<typeof useTheme>;

interface FilterPillProps {
  label: string;
  selected: boolean;
  theme: Theme;
  onPress: () => void;
}

const pillStyle = (selected: boolean, theme: Theme) =>
  selected
    ? { backgroundColor: theme.primary.val, borderWidth: 0 }
    : { backgroundColor: theme.card.val, borderWidth: 1, borderColor: theme.borderColor.val };

const FilterPill = ({ label, selected, theme, onPress }: FilterPillProps) => (
  <Pressable
    style={{ flex: 1, alignItems: 'center', borderRadius: 6, paddingVertical: 8, ...pillStyle(selected, theme) }}
    onPress={onPress}>
    <Text
      fontSize={14}
      fontWeight="500"
      color={selected ? '$primaryForeground' : '$mutedForeground'}>
      {label}
    </Text>
  </Pressable>
);

const LoadingIndicator = () => (
  <View
    marginTop={32}
    alignItems="center">
    <View style={{ width: 36, height: 36 }}>
      <Image
        source="sf:progress.indicator"
        style={{ width: 36, height: 36 }}
        tintColor="gray"
      />
    </View>
  </View>
);

const EmptyBoards = ({ message }: { message: string }) => (
  <View
    flex={1}
    alignItems="center"
    justifyContent="center"
    gap={16}
    paddingVertical={80}>
    <Text
      textAlign="center"
      fontSize={18}
      color="$mutedForeground">
      {message}
    </Text>
  </View>
);

interface BoardSectionProps {
  title: string;
  description: string;
  boards: Board[];
  showOwner?: boolean;
}

const BoardSection = ({ title, description, boards, showOwner }: BoardSectionProps) => (
  <View gap={12}>
    <View gap={4}>
      <Text
        fontSize={24}
        fontWeight="700"
        color="$color">
        {title}
      </Text>
      <Text
        fontSize={14}
        color="$mutedForeground">
        {description}
      </Text>
    </View>
    <View gap={12}>
      {boards.map((board) => (
        <BoardCard
          key={board._id}
          board={board}
          showOwner={showOwner}
        />
      ))}
    </View>
  </View>
);

interface BoardSectionsProps {
  myBoards: Board[];
  teamBoards: Board[];
}

const BoardSections = ({ myBoards, teamBoards }: BoardSectionsProps) => {
  const { t } = useTranslation();
  return (
    <View gap={24}>
      {myBoards.length > 0 ? (
        <BoardSection
          title={t('kanban.myBoards')}
          description={t('kanban.myBoardsDescription')}
          boards={myBoards}
        />
      ) : null}
      {teamBoards.length > 0 ? (
        <BoardSection
          title={t('kanban.teamBoards')}
          description={t('kanban.teamBoardsDescription')}
          boards={teamBoards}
          showOwner
        />
      ) : null}
    </View>
  );
};

interface BoardsBodyProps extends BoardSectionsProps {
  view: BoardsViewState;
}

const BoardsBody = ({ view, myBoards, teamBoards }: BoardsBodyProps) => {
  const { t } = useTranslation();
  if (view === 'loading') {
    return <LoadingIndicator />;
  }
  if (view === 'empty') {
    return <EmptyBoards message={t('kanban.noBoardsFound')} />;
  }
  return view === 'list' ? (
    <BoardSections
      myBoards={myBoards}
      teamBoards={teamBoards}
    />
  ) : null;
};

const BoardsScreen = () => {
  const { t } = useTranslation();
  const theme = useTheme();
  const { data, isLoading, refetch, isRefetching } = useBoards();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<BoardFilter>('all');

  const { myBoards, teamBoards } = visibleBoards(data, search, filter);
  const view = boardsViewState({ isLoading, isRefetching, visibleCount: myBoards.length + teamBoards.length });

  const filterLabels: Record<BoardFilter, string> = {
    all: t('kanban.allBoards'),
    my: t('kanban.myBoards'),
    team: t('kanban.teamBoards'),
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.background.val }}
      contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 32 }}
      contentInsetAdjustmentBehavior="automatic"
      refreshControl=<RefreshControl
        refreshing={isRefetching}
        onRefresh={() => {
          void refetch();
        }}
      />>
      <Stack.Screen
        options={{
          title: t('sidebar.overview'),
          headerLargeTitle: true,
          headerSearchBarOptions: {
            placeholder: t('kanban.searchBoards'),
            onChangeText: (event) => {
              setSearch(event.nativeEvent.text);
            },
            onCancelButtonPress: () => {
              setSearch('');
            },
          },
        }}
      />

      {/* Header Section */}
      <View
        gap={12}
        paddingTop={16}
        paddingBottom={16}>
        {/* New Board Button */}
        <Link
          href="/boards/form"
          asChild>
          <Pressable>
            <View
              alignItems="center"
              justifyContent="center"
              borderRadius={8}
              backgroundColor="$primary"
              paddingHorizontal={16}
              paddingVertical={12}
              style={{ borderCurve: 'continuous' }}>
              <Text
                fontSize={14}
                fontWeight="500"
                color="$primaryForeground">
                {t('kanban.newBoard')}
              </Text>
            </View>
          </Pressable>
        </Link>

        {/* Filter Pills */}
        <View
          flexDirection="row"
          gap={8}>
          {BOARD_FILTERS.map((f) => (
            <FilterPill
              key={f}
              label={filterLabels[f]}
              selected={f === filter}
              theme={theme}
              onPress={() => {
                setFilter(f);
              }}
            />
          ))}
        </View>
      </View>

      <BoardsBody
        view={view}
        myBoards={myBoards}
        teamBoards={teamBoards}
      />
    </ScrollView>
  );
};

export default BoardsScreen;
