import { Button } from '@repo/forms';
import type { Meta, StoryObj } from '@storybook/react-native-web-vite';
import { useRef, useState } from 'react';
import { Text, XStack, YStack } from 'tamagui';

import { TreeView } from './TreeView';
import type { TreeNode, TreeViewProps } from './TreeView';

const folders: TreeNode[] = [
  {
    id: 'folders',
    label: 'Folders',
    children: [
      {
        id: 'archive',
        label: 'Archive',
        children: Array.from({ length: 500 }, (_, index) => ({
          id: `item-${index}`,
          label: `Item ${String(index).padStart(3, '0')}`,
        })),
      },
    ],
  },
  { id: 'other', label: 'Other', children: [{ id: 'other-item', label: 'Other item' }] },
];

const meta: Meta<typeof TreeView> = {
  title: 'Components/TreeView',
  component: TreeView,
  args: { height: 240, ariaLabel: 'Reveal fixture' },
  parameters: { status: { type: 'stable' } },
};
export default meta;
type Story = StoryObj<typeof TreeView>;

/** Odd rows render taller (NaN, from non-item ids, is not odd). */
const isTallRow = (node: TreeNode): boolean => Number(node.id.replace('item-', '')) % 2 === 1;

/** Odd rows render taller with a detail line, so the 500-item fixtures have variable heights. */
const renderVariableHeightNode = (node: TreeNode) => {
  const tall = isTallRow(node);
  return (
    <YStack
      minHeight={tall ? 80 : 32}
      justifyContent="center">
      <Text>{node.label}</Text>
      {tall && <Text fontSize="$2">Additional detail</Text>}
    </YStack>
  );
};

interface FixtureAction {
  label: string;
  run: () => void;
}

/** A wrapping row of fixture buttons. */
const ActionRow = ({ actions }: { actions: FixtureAction[] }) => (
  <XStack
    gap="$2"
    flexWrap="wrap">
    {actions.map((action) => (
      <Button
        key={action.label}
        onPress={() => {
          action.run();
        }}>
        {action.label}
      </Button>
    ))}
  </XStack>
);

type RevealRequest = TreeViewProps['revealRequest'];

interface Completion {
  request: NonNullable<RevealRequest>;
  count: number;
}

/** State of the controlled-reveal fixture: data, expansion, selection, the reveal request and how it completed. */
const useRevealFixture = () => {
  const [nodes, setNodes] = useState(folders);
  const [expandedIds, setExpandedIds] = useState<string[]>(['other']);
  const [selectedId, setSelectedId] = useState<string>();
  const [revealRequest, setRevealRequest] = useState<RevealRequest>();
  const [completion, setCompletion] = useState<Completion>();
  const [deferExpansion, setDeferExpansion] = useState(false);
  const [pendingExpansion, setPendingExpansion] = useState<string[]>();
  const [hidden, setHidden] = useState(false);
  const sequence = useRef(0);
  const reveal = (id: string) => {
    setSelectedId(id);
    sequence.current += 1;
    setRevealRequest({ id, requestId: sequence.current });
  };
  return {
    nodes,
    setNodes,
    expandedIds,
    setExpandedIds,
    selectedId,
    setSelectedId,
    revealRequest,
    completion,
    setCompletion,
    deferExpansion,
    setDeferExpansion,
    pendingExpansion,
    setPendingExpansion,
    hidden,
    setHidden,
    reveal,
  };
};

type RevealFixtureState = ReturnType<typeof useRevealFixture>;

const RevealControls = ({ fixture }: { fixture: RevealFixtureState }) => {
  const { reveal, setSelectedId, setExpandedIds, setNodes, setHidden, setDeferExpansion } = fixture;
  const { deferExpansion, hidden, pendingExpansion, setPendingExpansion } = fixture;
  const acceptPending = () => {
    if (pendingExpansion) {
      setExpandedIds(pendingExpansion);
      setPendingExpansion(undefined);
    }
  };
  const dataActions: FixtureAction[] = [
    {
      label: 'Remove data',
      run: () => {
        setNodes([]);
      },
    },
    {
      label: 'Deliver data',
      run: () => {
        setNodes(folders);
      },
    },
    {
      label: hidden ? 'Show tree' : 'Hide tree',
      run: () => {
        setHidden((value) => !value);
      },
    },
    {
      label: deferExpansion ? 'Accept expansion immediately' : 'Defer expansion',
      run: () => {
        setDeferExpansion((value) => !value);
      },
    },
    ...(pendingExpansion ? [{ label: 'Accept pending expansion', run: acceptPending }] : []),
  ];
  return (
    <>
      <ActionRow
        actions={[
          {
            label: 'Reveal last item',
            run: () => {
              reveal('item-499');
            },
          },
          {
            label: 'Reveal first item',
            run: () => {
              reveal('item-0');
            },
          },
          {
            label: 'Reveal other item',
            run: () => {
              reveal('other-item');
            },
          },
          {
            label: 'Select only',
            run: () => {
              setSelectedId('item-499');
            },
          },
          {
            label: 'Collapse archive',
            run: () => {
              setExpandedIds(['other']);
            },
          },
        ]}
      />
      <ActionRow actions={dataActions} />
    </>
  );
};

const RevealStatus = ({
  revealRequest,
  expandedIds,
  completion,
}: Pick<RevealFixtureState, 'revealRequest' | 'expandedIds' | 'completion'>) => (
  <>
    <Text>500 variable-height items. Request: {revealRequest?.requestId ?? 'none'}</Text>
    <Text>
      Target: {revealRequest?.id ?? 'none'}. Expanded: {expandedIds.join(', ')}
    </Text>
    <Text>
      Measured completion: {completion ? `${completion.request.id} (${completion.request.requestId})` : 'none'}.
      Callback count: {completion?.count ?? 0}
    </Text>
  </>
);

const RevealFixture = (args: TreeViewProps) => {
  const fixture = useRevealFixture();
  const { nodes, expandedIds, selectedId, revealRequest, completion, deferExpansion, hidden } = fixture;
  const { setExpandedIds, setPendingExpansion, setCompletion, setSelectedId } = fixture;
  return (
    <YStack
      gap="$3"
      width="100%"
      maxWidth={700}>
      <RevealControls fixture={fixture} />
      <RevealStatus
        revealRequest={revealRequest}
        expandedIds={expandedIds}
        completion={completion}
      />
      <YStack display={hidden ? 'none' : 'flex'}>
        <TreeView
          {...args}
          nodes={nodes}
          expandedIds={expandedIds}
          onExpandedIdsChange={(ids) => {
            if (deferExpansion) {
              setPendingExpansion(ids);
            } else {
              setExpandedIds(ids);
            }
          }}
          selectedId={selectedId}
          revealRequest={revealRequest}
          onRevealComplete={(request) => {
            setCompletion((previous) => ({ request, count: (previous?.count ?? 0) + 1 }));
            args.onRevealComplete?.(request);
          }}
          onNodeSelect={(node) => {
            setSelectedId(node.id);
          }}
          renderNode={renderVariableHeightNode}
        />
      </YStack>
    </YStack>
  );
};

export const ControlledReveal = {
  name: 'Controlled reveal with 500 variable-height items',
  render: (args: TreeViewProps) => <RevealFixture {...args} />,
} satisfies Story;

/** State of the retained-scroll fixture: mount lifecycle, data, the retained offset and the pending reveal. */
const useRetainedScrollFixture = () => {
  const [mounted, setMounted] = useState(true);
  const [generation, setGeneration] = useState(0);
  const [nodes, setNodes] = useState(folders);
  const [hidden, setHidden] = useState(false);
  const [taller, setTaller] = useState(false);
  const [savedOffset, setSavedOffset] = useState<number>();
  const [observations, setObservations] = useState(0);
  const [revealRequest, setRevealRequest] = useState<RevealRequest>();
  const [completion, setCompletion] = useState<string>();
  const sequence = useRef(0);
  const revealLast = () => {
    sequence.current += 1;
    setRevealRequest({ id: 'item-499', requestId: sequence.current });
  };
  const remount = () => {
    setMounted(true);
    setGeneration((value) => value + 1);
  };
  return {
    mounted,
    setMounted,
    generation,
    nodes,
    setNodes,
    hidden,
    setHidden,
    taller,
    setTaller,
    savedOffset,
    setSavedOffset,
    observations,
    setObservations,
    revealRequest,
    setRevealRequest,
    completion,
    setCompletion,
    revealLast,
    remount,
  };
};

type RetainedFixtureState = ReturnType<typeof useRetainedScrollFixture>;

const RetainedControls = ({ fixture }: { fixture: RetainedFixtureState }) => {
  const { mounted, hidden, taller, setMounted, setNodes, setHidden, setTaller, revealLast, remount } = fixture;
  return (
    <>
      <ActionRow
        actions={[
          {
            label: mounted ? 'Unmount tree' : 'Mount tree',
            run: () => {
              setMounted((value) => !value);
            },
          },
          {
            label: 'Remount without data',
            run: () => {
              setNodes([]);
              remount();
            },
          },
          {
            label: 'Deliver data',
            run: () => {
              setNodes(folders);
            },
          },
          {
            label: 'Remount hidden',
            run: () => {
              setHidden(true);
              remount();
            },
          },
          {
            label: hidden ? 'Show tree' : 'Hide tree',
            run: () => {
              setHidden((value) => !value);
            },
          },
        ]}
      />
      <ActionRow
        actions={[
          { label: 'Reveal last item', run: revealLast },
          {
            label: 'Remount with reveal',
            run: () => {
              revealLast();
              remount();
            },
          },
          {
            label: taller ? 'Use configured height' : 'Double viewport height',
            run: () => {
              setTaller((value) => !value);
            },
          },
        ]}
      />
    </>
  );
};

const RetainedStatus = ({
  fixture,
  initialScrollOffset,
}: {
  fixture: RetainedFixtureState;
  initialScrollOffset: number | undefined;
}) => {
  const { mounted, savedOffset, observations, revealRequest, completion } = fixture;
  return (
    <>
      <Text>
        Retained observed offset: {savedOffset ?? 'none'}. Observations: {observations}.
      </Text>
      <Text>
        Initial fallback: {initialScrollOffset ?? 'none'}. Mounted: {String(mounted)}.
      </Text>
      <Text>
        Pending reveal: {revealRequest?.requestId ?? 'none'}. Measured completion: {completion ?? 'none'}.
      </Text>
    </>
  );
};

const RetainedScrollFixture = (args: TreeViewProps) => {
  const fixture = useRetainedScrollFixture();
  const { mounted, generation, nodes, hidden, taller, savedOffset, revealRequest } = fixture;
  const { setSavedOffset, setObservations, setRevealRequest, setCompletion } = fixture;
  const [expandedIds, setExpandedIds] = useState(['folders', 'archive', 'other']);
  return (
    <YStack
      gap="$3"
      width="100%"
      maxWidth={700}>
      <Text>
        Scroll manually, unmount, then mount. The observed offset and expansion survive outside the tree. Remount with
        delayed data or a hidden host to check deferred restoration.
      </Text>
      <RetainedControls fixture={fixture} />
      <RetainedStatus
        fixture={fixture}
        initialScrollOffset={args.initialScrollOffset}
      />
      <YStack display={hidden ? 'none' : 'flex'}>
        {mounted && (
          <TreeView
            {...args}
            key={generation}
            nodes={nodes}
            height={taller ? (args.height ?? 240) * 2 : args.height}
            expandedIds={expandedIds}
            onExpandedIdsChange={setExpandedIds}
            initialScrollOffset={savedOffset ?? args.initialScrollOffset}
            onScrollOffsetChange={(offset) => {
              setSavedOffset(offset);
              setObservations((value) => value + 1);
              args.onScrollOffsetChange?.(offset);
            }}
            revealRequest={revealRequest}
            onRevealComplete={(request) => {
              setCompletion(`${request.id} (${request.requestId})`);
              setRevealRequest((pending) => (pending?.requestId === request.requestId ? undefined : pending));
              args.onRevealComplete?.(request);
            }}
            renderNode={renderVariableHeightNode}
          />
        )}
      </YStack>
    </YStack>
  );
};

export const RetainedScroll = {
  name: 'Retained scroll across unmount and delayed layout',
  args: { initialScrollOffset: 640.5, ariaLabel: 'Retained scroll fixture' },
  render: (args: TreeViewProps) => <RetainedScrollFixture {...args} />,
} satisfies Story;
