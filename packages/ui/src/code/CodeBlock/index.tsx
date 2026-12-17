/**
 * File: /src/code/code_block/index.tsx
 * Project: @repo/ui
 *
 * Standalone code block with shiki syntax highlighting.
 * No longer requires MDX compilation -- renders directly using shiki tokens.
 */

import { ClipboardIcon } from '@phosphor-icons/react';
import { Button, Input, zIndex } from '@repo/forms';
import {
  MIN_PRESS_TARGET,
  useTouchSurface,
  pressTargetHitSlop,
  sizeRecipeForToken,
  useResolvedKnobs,
  transitionProps,
} from '@repo/theme';
import { LinearGradient } from '@tamagui/linear-gradient';
import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { FontSizeTokens, TamaguiElement } from 'tamagui';
import { Spacer, XStack, YStack } from 'tamagui';

import { settleMs } from '../../AnimateHeight';
import { ErrorBoundary } from '../../ErrorBoundary';
import { useCopyFeedback } from '../../feedback/copy';
import { NotifyRegion } from '../../feedback/NotifyHost';
import { ScrollView } from '../../ScrollView';
import { useTranslation } from '../../shared/i18n';
import { Code } from '../Code';
import { HighlightedCode } from '../HighlightedCode';
import { useShikiTokens } from '../Highlighter';
import { Pre } from '../Pre';

/** Visible lines before the "show more" clamp (content constraint). */
const VISIBLE_LINES = 22;

/** Code line-height px per size-token stop — clamp/fade derive from this. */
const lineHeightBySize = new Map<string, number>([
  ['$2', 16],
  ['$3', 16],
  ['$4', 18],
  ['$5', 20],
  ['$6', 22],
]);

const clampHeightForSize = (sizeToken: string): number => VISIBLE_LINES * (lineHeightBySize.get(sizeToken) ?? 18);

const NO_HIGHLIGHT_LINES: number[] = [];

export interface CodeBlockProps {
  /** The code to highlight */
  children?: string;
  /** Programming language (e.g. "tsx", "bash", "json") */
  language?: string;
  /** Shiki theme name */
  theme?: string;
  /** Whether to show line numbers */
  showLineNumbers?: boolean;
  /** Lines to highlight (1-indexed, e.g. [1, 3, 5]) */
  highlightLines?: number[];
  /** Whether copy button is disabled */
  disableCopy?: boolean;
  /** Font size token */
  size?: string;
}

const canTweenReveal = (
  transition: Parameters<typeof settleMs>[0],
  fullHeight: number | null,
  clampHeight: number,
): fullHeight is number => transition != null && transition !== '' && fullHeight != null && fullHeight > clampHeight;

/**
 * Reveal tween: "Show more" measures the clamped wrapper's full content
 * height and tweens maxHeight (size-derived) → measured px on the knob
 * transition (revealing to intrinsic height cannot tween — the
 * AnimationLab auto-height defect), then releases the clamp once settled.
 */
const useRevealClamp = (isLong: boolean, transition: Parameters<typeof settleMs>[0], clampHeight: number) => {
  const [isCutoff, setIsCutoff] = useState(isLong);
  const [expandTarget, setExpandTarget] = useState<number | null>(null);
  const clampRef = useRef<(TamaguiElement & { scrollHeight?: number }) | null>(null);
  const revealTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (revealTimerRef.current != null) {
        clearTimeout(revealTimerRef.current);
      }
    },
    [],
  );
  const revealAll = () => {
    // scrollHeight exists on web DOM nodes only; native elements leave it undefined.
    const fullHeight = clampRef.current?.scrollHeight ?? null;
    // No tween possible (reduced motion / animation=none, native — the RN
    // driver applies layout props directly — or nothing to grow): reveal now.
    if (!canTweenReveal(transition, fullHeight, clampHeight)) {
      setIsCutoff(false);
      return;
    }
    setExpandTarget(fullHeight);
    revealTimerRef.current = setTimeout(() => {
      revealTimerRef.current = null;
      // content height equals the clamp by now — removing it is invisible
      setExpandTarget(null);
      setIsCutoff(false);
    }, settleMs(transition));
  };
  return { isCutoff, expandTarget, clampRef, revealAll };
};

const RevealFade = ({ height, label, onReveal }: { height: number; label: string; onReveal: () => void }) => (
  <LinearGradient
    position="absolute"
    bottom={0}
    left={0}
    right={0}
    height={height}
    colors={['$backgroundTransparent', '$background']}
    zIndex={zIndex.localTop}>
    <Spacer flex={1} />
    <Button
      onPress={onReveal}
      alignSelf="center">
      {label}
    </Button>
    <Spacer size="$4" />
  </LinearGradient>
);

const CopyCap = ({ size, onActivate }: { size: FontSizeTokens; onActivate: () => void }) => {
  const touch = useTouchSurface();
  const capSquare = sizeRecipeForToken(String(size), { touch }).height;
  return (
    <XStack
      position="absolute"
      top={0}
      insetInlineEnd={0}
      zIndex={zIndex.localTop}>
      <Input.Button
        glyphRing
        size={size}
        type="button"
        aria-label="Copy to clipboard"
        data-press-min={MIN_PRESS_TARGET}
        hitSlop={capSquare < MIN_PRESS_TARGET ? pressTargetHitSlop(capSquare) : undefined}
        onPress={onActivate}
        onKeyDown={(e: KeyboardEvent<HTMLDivElement>) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            e.stopPropagation();
            onActivate();
          }
        }}>
        <Input.Icon aria-hidden>
          <ClipboardIcon />
        </Input.Icon>
      </Input.Button>
    </XStack>
  );
};

export const CodeBlock = (props: CodeBlockProps) => {
  const {
    children = '',
    language = 'tsx',
    theme,
    showLineNumbers: propShowLineNumbers,
    highlightLines = NO_HIGHLIGHT_LINES,
    disableCopy,
    size,
  } = props;
  const { region, copy } = useCopyFeedback();
  const { t } = useTranslation();
  const { knobProps } = useResolvedKnobs();
  // Content type scale follows the size knob (via sizeToken);
  // an explicit size prop ejects.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- SAFETY: `size` is documented as a font size token and sizeToken is a `$n` size stop
  const codeSize = (size ?? knobProps.sizeToken) as FontSizeTokens;
  const codeText = children.trim();
  const tokens = useShikiTokens(codeText, language, theme);
  const clampHeight = clampHeightForSize(String(codeSize));
  const fadeHeight = Math.round(clampHeight / 2);

  const lines = tokens?.length ?? codeText.split('\n').length;
  const showLineNumbers = propShowLineNumbers ?? lines > 10;
  const isLong = lines > VISIBLE_LINES;
  const { transition } = knobProps;
  const { isCutoff, expandTarget, clampRef, revealAll } = useRevealClamp(isLong, transition, clampHeight);
  const clamped = isCutoff || expandTarget != null;
  // Copy is the same Input.Button glyph-ring cap the CopyField/Password
  // slot uses; confirm is notify() and the glyph does not flip
  // (this replaces TooltipSimple + icon-swap).
  const showCopy = Boolean(codeText) && !disableCopy;
  const activateCopy = () => {
    void copy(codeText);
  };

  return (
    <YStack
      position="relative"
      marginBottom="$4">
      <ErrorBoundary>
        <YStack
          ref={clampRef}
          position="relative"
          {...transitionProps(transition)}
          {...(clamped && {
            maxHeight: expandTarget ?? clampHeight,
            overflow: 'hidden' as const,
            ...knobProps.borderRadius,
          })}>
          {isCutoff && expandTarget == null && (
            <RevealFade
              height={fadeHeight}
              label={t('Show more')}
              onReveal={revealAll}
            />
          )}
          <Pre
            {...knobProps.borderRadius}
            padding={0}
            marginBottom={0}>
            <ScrollView
              style={{ width: '100%' }}
              contentContainerStyle={{ minWidth: '100%' }}
              horizontal
              showsHorizontalScrollIndicator={false}>
              <Code
                backgroundColor="transparent"
                flex={1}
                borderWidth={0}
                {...knobProps.panelPadding}
                size={codeSize}
                data-register="code">
                <HighlightedCode
                  tokens={tokens}
                  highlightLines={highlightLines}
                  showLineNumbers={showLineNumbers}
                  fontSize={codeSize}>
                  {codeText}
                </HighlightedCode>
              </Code>
            </ScrollView>
          </Pre>
          {showCopy && (
            <CopyCap
              size={codeSize}
              onActivate={activateCopy}
            />
          )}
        </YStack>
      </ErrorBoundary>
      <NotifyRegion
        scope="field"
        region={region}
        compact
      />
    </YStack>
  );
};
