import DateTimePicker from '@react-native-community/datetimepicker';
import type { DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { useResolvedKnobs } from '@repo/theme';
/**
 * OS date/time sheet — iOS spinner/calendar, Android Material dialog.
 *
 * Catalog DatePicker/TimePicker/DatetimePicker on web keep the house calendar
 * and time panel. On native those controls are the ones users expect: the
 * iOS 14+ inline calendar, the time *wheel*, and Android's dialog. This
 * sheet is the shared chrome so the three fields do not each invent a Modal.
 *
 * `native={false}` on a field skips this and keeps the catalog overlay.
 */
import { useCallback, useState } from 'react';
import { Modal, Pressable, StyleSheet, useColorScheme, Platform } from 'react-native';
import { Text, View, XStack, YStack, useTheme, useThemeName } from 'tamagui';

import { formCommonColors } from '../../shared/color-ramps';
import { t } from '../../shared/t';
import { themeTokenValue } from '../field-helpers';

import { osDateTimeIosDisplay } from './os-date-time-ios-display';
import { boundsFor, withTimeOf } from './os-date-time-merge';

export type OsDateTimeMode = 'date' | 'time' | 'datetime';

export interface OsDateTimeSheetProps {
  open: boolean;
  value: Date;
  mode: OsDateTimeMode;
  minDate?: Date;
  maxDate?: Date;
  onCancel: () => void;
  onConfirm: (value: Date) => void;
}

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  wheel: { height: 216 },
  calendar: { height: 360 },
});

const useNativePickerScheme = (): 'light' | 'dark' => {
  const themeName = useThemeName();
  const osScheme = useColorScheme();
  if (themeName) {
    return themeName.startsWith('dark') ? 'dark' : 'light';
  }
  return osScheme === 'dark' ? 'dark' : 'light';
};

/** Draft value, the datetime date-then-time step, and re-seeding on each open. */
const useSheetDraft = ({ open, value, mode }: Pick<OsDateTimeSheetProps, 'open' | 'value' | 'mode'>) => {
  const [showTimePicker, setShowTimePicker] = useState(false);
  const [temp, setTemp] = useState(value);
  const pickerMode: 'date' | 'time' = mode === 'time' || (mode === 'datetime' && showTimePicker) ? 'time' : 'date';

  const reset = useCallback(() => {
    setShowTimePicker(false);
    setTemp(value);
  }, [value]);

  const [wasOpen, setWasOpen] = useState(false);
  if (open && !wasOpen) {
    setWasOpen(true);
    setTemp(value);
    setShowTimePicker(false);
  } else if (!open && wasOpen) {
    setWasOpen(false);
  }
  return { showTimePicker, setShowTimePicker, temp, setTemp, pickerMode, reset };
};

type SheetDraft = ReturnType<typeof useSheetDraft>;

/** Android: the OS dialog; a datetime pick is two dialogs (date, then time). */
const androidChangeHandler =
  ({
    mode,
    draft,
    onCancel,
    onConfirm,
  }: Pick<OsDateTimeSheetProps, 'mode' | 'onCancel' | 'onConfirm'> & { draft: SheetDraft }) =>
  (event: DateTimePickerEvent, selected?: Date) => {
    const { temp, setTemp, showTimePicker, setShowTimePicker, reset } = draft;
    if (event.type === 'dismissed') {
      reset();
      onCancel();
      return;
    }
    if (event.type !== 'set' || !selected) {
      return;
    }
    if (mode === 'datetime' && !showTimePicker) {
      setTemp(selected);
      setShowTimePicker(true);
      return;
    }
    onConfirm(mode === 'datetime' ? withTimeOf(temp, selected) : selected);
    reset();
  };

/** iOS: the time step of a datetime pick keeps the date chosen in the first step. */
const iosChangeHandler =
  (mode: OsDateTimeMode, draft: SheetDraft) => (_event: DateTimePickerEvent, selected?: Date) => {
    if (!selected) {
      return;
    }
    draft.setTemp(mode === 'datetime' && draft.showTimePicker ? withTimeOf(draft.temp, selected) : selected);
  };

interface IosSheetProps {
  mode: OsDateTimeMode;
  minDate?: Date;
  maxDate?: Date;
  onCancel: () => void;
  draft: SheetDraft;
  onConfirm: () => void;
}

const IosSheet = ({ mode, minDate, maxDate, onCancel, draft, onConfirm }: IosSheetProps) => {
  const { knobProps } = useResolvedKnobs();
  const themeVariant = useNativePickerScheme();
  const theme = useTheme();
  const { pickerMode, temp, showTimePicker, setShowTimePicker } = draft;
  const needsNext = mode === 'datetime' && !showTimePicker;
  return (
    <Modal
      transparent
      animationType="fade"
      visible
      onRequestClose={onCancel}>
      <Pressable
        style={styles.modalOverlay}
        onPress={onCancel}>
        <View
          pointerEvents="none"
          position="absolute"
          top={0}
          right={0}
          bottom={0}
          left={0}
          backgroundColor="$shadow6"
        />
        <Pressable
          onPress={(e) => {
            e.stopPropagation();
          }}>
          <YStack
            {...knobProps.elevatedSurface}
            borderBottomLeftRadius={0}
            borderBottomRightRadius={0}>
            <XStack
              justifyContent="space-between"
              {...knobProps.panelPadding}>
              <Pressable
                onPress={onCancel}
                accessibilityRole="button">
                <Text color={formCommonColors.text}>{t('Cancel')}</Text>
              </Pressable>
              <Pressable
                onPress={
                  needsNext
                    ? () => {
                        setShowTimePicker(true);
                      }
                    : onConfirm
                }
                accessibilityRole="button">
                <Text color="$accentBackground">{needsNext ? t('Next') : t('Done')}</Text>
              </Pressable>
            </XStack>
            <YStack {...knobProps.panelPadding}>
              <DateTimePicker
                value={temp}
                mode={pickerMode}
                display={osDateTimeIosDisplay(pickerMode)}
                themeVariant={themeVariant}
                accentColor={themeTokenValue(theme, 'accentBackground')}
                onChange={iosChangeHandler(mode, draft)}
                {...boundsFor(mode, minDate, maxDate)}
                style={pickerMode === 'time' ? styles.wheel : styles.calendar}
              />
            </YStack>
          </YStack>
        </Pressable>
      </Pressable>
    </Modal>
  );
};

export const OsDateTimeSheet = (props: OsDateTimeSheetProps) => {
  const { open, value, mode, minDate, maxDate, onCancel, onConfirm } = props;
  const draft = useSheetDraft({ open, value, mode });

  if (!open) {
    return null;
  }

  if (Platform.OS !== 'ios') {
    return (
      <DateTimePicker
        value={draft.temp}
        mode={draft.pickerMode}
        display="default"
        onChange={androidChangeHandler({ mode, draft, onCancel, onConfirm })}
        {...boundsFor(mode, minDate, maxDate)}
      />
    );
  }

  return (
    <IosSheet
      mode={mode}
      minDate={minDate}
      maxDate={maxDate}
      onCancel={onCancel}
      draft={draft}
      onConfirm={() => {
        onConfirm(draft.temp);
        draft.reset();
      }}
    />
  );
};
