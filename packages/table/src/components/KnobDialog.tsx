/**
 * KnobDialog - Tamagui Dialog wrapped with knob-wired styling.
 *
 * Since no shared Dialog component exists in the codebase, this internal
 * wrapper applies useResolvedKnobs to Tamagui's Dialog for consistent
 * borderRadius, elevation, and sizing across the table package.
 */

import { elevationShadow, useResolvedKnobs } from '@repo/theme';
import { Dialog, DialogShowFocus } from '@repo/ui';
import type React from 'react';

export interface KnobDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  modal?: boolean;
  children: React.ReactNode;
}

export const KnobDialog = ({ open, onOpenChange, modal = true, children }: KnobDialogProps) => (
  <Dialog
    modal={modal}
    open={open}
    onOpenChange={onOpenChange}>
    {children}
  </Dialog>
);

export interface KnobDialogContentProps {
  children: React.ReactNode;
  minWidth?: number;
}

export const KnobDialogContent = ({ children, minWidth }: KnobDialogContentProps) => {
  const { knobProps } = useResolvedKnobs();

  return (
    <Dialog.Portal>
      <Dialog.Overlay
        key="overlay"
        transition="quick"
        opacity="0.5 enter:0 exit:0"
      />

      <Dialog.Content
        {...knobProps.elevatedSurface}
        transition={{
          preset: 'quick',
          opacity: { preset: 'quick', spring: { overshootClamping: true } },
          properties: 'transform, opacity',
        }}
        x="enter:0 exit:0"
        y="enter:-20px exit:10px"
        opacity="enter:0 exit:0"
        scale="enter:0.9 exit:0.95"
        {...knobProps.gapLg}
        {...elevationShadow(knobProps.elevation)}
        {...(minWidth !== undefined && minWidth !== 0 ? { minWidth } : {})}
        key="content">
        {children}
        <DialogShowFocus />
      </Dialog.Content>
    </Dialog.Portal>
  );
};

// Re-export Dialog sub-components for convenience
export const KnobDialogTrigger = Dialog.Trigger;
export const KnobDialogTitle = Dialog.Title;
export const KnobDialogDescription = Dialog.Description;
export const KnobDialogClose = Dialog.Close;
