'use client';

import { SearchInput, Select } from '@repo/forms';
import { Button, Card, CardHeader, H2, H3, Paragraph, ScrollView, Spinner, XStack, YStack } from '@repo/ui';
import { MoreHorizontal } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { useBoards } from '@/hooks/use-boards';
import { useHydrated } from '@/hooks/use-hydrated';
import { isBlank, ownerName, projectTitles } from '@/lib/board-display';
import type { Board } from '@/types/db-interface';

import { BoardActions } from './board/BoardActions';
import NewBoardDialog from './board/NewBoardDialog';
import { useBoardFilter } from './use-board-filter';
import { useBoardHandlers } from './use-board-handlers';
import { useBoardRefresh } from './use-board-refresh';
import { useLoginSuccess } from './use-login-success';

const stopCardPress = (e: React.SyntheticEvent) => {
  e.stopPropagation();
};

const BoardDetails = ({ board, showOwner }: { board: Board; showOwner: boolean }) => {
  const t = useTranslations('kanban');
  return (
    <YStack gap="$1">
      <Paragraph
        size="$3"
        color="$color10"
        marginBottom="$1">
        {isBlank(board.description) ? t('noDescription') : board.description}
      </Paragraph>
      {showOwner ? <Paragraph size="$3">{`${t('owner')}: ${ownerName(board.owner)}`}</Paragraph> : null}
      <Paragraph size="$3">
        {`${t('projects')}: ${projectTitles(board.projects)}`}
      </Paragraph>
      <Paragraph size="$3">{`${t('members')}: ${board.members.map((m) => m.name).join(', ')}`}</Paragraph>
    </YStack>
  );
};

interface BoardSectionProps {
  titleKey: 'myBoards' | 'teamBoards';
  descriptionKey: 'myBoardsDescription' | 'teamBoardsDescription';
  emptyKey: 'noBoardsFound' | 'noTeamBoardsFound';
  boards: Board[] | undefined;
  owned: boolean;
  onBoardClick: (boardId: string) => void;
  onBoardDelete: (boardId: string) => void;
}

const BoardSection = ({
  titleKey,
  descriptionKey,
  emptyKey,
  boards,
  owned,
  onBoardClick,
  onBoardDelete,
}: BoardSectionProps) => {
  const t = useTranslations('kanban');
  return (
    <YStack
      render="section"
      gap="$2">
      <H2
        size="$8"
        paddingHorizontal="$4"
        testID={`${titleKey}Title`}>
        {t(titleKey)}
      </H2>
      <Paragraph
        size="$3"
        color="$color10"
        paddingHorizontal="$4">
        {t(descriptionKey)}
      </Paragraph>
      {boards?.length === 0 ? (
        <Paragraph
          color="$color10"
          paddingHorizontal="$4">
          {t(emptyKey)}
        </Paragraph>
      ) : (
        <XStack
          flexWrap="wrap"
          gap="$4"
          padding="$4">
          {boards?.map((board) => (
            <Card
              key={board._id}
              testID={`board-card-${board._id}`}
              tier="elevated"
              cursor="pointer"
              width="100%"
              $md={{ width: 'calc(50% - 8px)' }}
              $lg={{ width: 'calc(33.333% - 11px)' }}
              hoverStyle={{ borderColor: '$color8' }}
              onPress={() => {
                onBoardClick(board._id);
              }}>
              <CardHeader
                flexDirection="row"
                alignItems="center"
                justifyContent="space-between">
                <H3 size="$6">{board.title}</H3>
                {owned ? (
                  // Plain DOM wrapper: React events from the menu/dialog portals
                  // bubble through the React tree, so stop them before the card.
                  <div
                    role="presentation"
                    style={{ display: 'contents' }}
                    onClick={stopCardPress}
                    onKeyDown={stopCardPress}>
                    <BoardActions
                      board={board}
                      onDelete={() => {
                        onBoardDelete(board._id);
                      }}>
                      <Button
                        chromeless
                        size="$3"
                        icon={MoreHorizontal}
                        aria-label={board.title ? `${board.title} actions` : 'Board actions'}
                      />
                    </BoardActions>
                  </div>
                ) : null}
              </CardHeader>
              <BoardDetails
                board={board}
                showOwner={!owned}
              />
            </Card>
          ))}
        </XStack>
      )}
    </YStack>
  );
};

const LoadingBoards = () => {
  const t = useTranslations('kanban');
  return (
    <YStack
      flex={1}
      alignItems="center"
      justifyContent="center"
      gap="$4">
      <Spinner size="large" />
      <Paragraph>{t('loading')}</Paragraph>
    </YStack>
  );
};

export const BoardOverview = () => {
  const { myBoards, teamBoards, loading: boardsLoading, refresh } = useBoards();
  const t = useTranslations('kanban');
  // Ensure consistent SSR/client hydration
  const mounted = useHydrated();
  const isProcessingLogin = useLoginSuccess(refresh);
  const { handleBoardClick, handleBoardDelete } = useBoardHandlers(refresh);

  useBoardRefresh({ refresh, myBoards, teamBoards, loading: boardsLoading });

  const {
    search,
    setSearch,
    filter,
    onFilterChange,
    filteredMyBoards,
    filteredTeamBoards,
    shouldShowMyBoards,
    shouldShowTeamBoards,
  } = useBoardFilter(myBoards, teamBoards);

  // Show loading state while processing login or loading boards
  // Also check !mounted to ensure consistent SSR/client hydration
  if (!mounted || isProcessingLogin || boardsLoading) {
    return <LoadingBoards />;
  }

  return (
    <YStack height="calc(100vh - 8rem)">
      <YStack
        position="sticky"
        top={0}
        zIndex={10}
        backgroundColor="$background"
        padding="$4"
        gap="$2"
        alignItems="flex-start"
        justifyContent="space-between"
        $sm={{ flexDirection: 'row', alignItems: 'center' }}>
        <YStack
          width="100%"
          $sm={{ width: 200 }}>
          <NewBoardDialog>
            <Button
              accent
              width="100%"
              testID="new-board-trigger">
              {t('newBoard')}
            </Button>
          </NewBoardDialog>
        </YStack>
        <XStack
          width="100%"
          gap="$2"
          $sm={{ width: 'auto' }}>
          <YStack
            flex={1}
            $sm={{ width: 200, flex: 0 }}>
            <SearchInput
              placeholder={t('searchBoards')}
              aria-label={t('searchBoards')}
              value={search}
              onChange={setSearch}
              inputProps={{ testID: 'board-search-input' }}
            />
          </YStack>
          <YStack
            width={160}
            testID="select-filter-trigger">
            <Select
              aria-label={t('filterBoards')}
              placeholder={t('filterBoards')}
              value={filter}
              onChange={onFilterChange}
              options={[
                { value: 'all', label: t('allBoards') },
                { value: 'my', label: t('myBoards') },
                { value: 'team', label: t('teamBoards') },
              ]}
            />
          </YStack>
        </XStack>
      </YStack>

      <ScrollView flex={1}>
        <YStack gap="$6">
          {shouldShowMyBoards && (
            <BoardSection
              titleKey="myBoards"
              descriptionKey="myBoardsDescription"
              emptyKey="noBoardsFound"
              boards={filteredMyBoards}
              owned
              onBoardClick={handleBoardClick}
              onBoardDelete={handleBoardDelete}
            />
          )}
          {shouldShowTeamBoards && (
            <BoardSection
              titleKey="teamBoards"
              descriptionKey="teamBoardsDescription"
              emptyKey="noTeamBoardsFound"
              boards={filteredTeamBoards}
              owned={false}
              onBoardClick={handleBoardClick}
              onBoardDelete={handleBoardDelete}
            />
          )}
        </YStack>
      </ScrollView>
    </YStack>
  );
};
