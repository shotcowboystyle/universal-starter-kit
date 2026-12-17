import DateTimePicker from '@react-native-community/datetimepicker';
import { Text, View } from '@tamagui/core';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, Pressable } from 'react-native';

import { FormField } from '@/components/form-field';
import { SelectRow } from '@/components/select-row';
import { translateOr } from '@/lib/confirm-delete';
import { formatDueDate } from '@/lib/task-form-values';

interface DueDateFieldProps {
  dueDate: Date | null;
  onChange: (date: Date) => void;
}

interface DatePickerPanelProps {
  value: Date;
  minimumDate: Date;
  onChange: (date: Date) => void;
  onDone: () => void;
}

const IosDatePicker = ({ value, minimumDate, onChange, onDone }: DatePickerPanelProps) => (
  <View
    marginTop={8}
    borderRadius={8}
    backgroundColor="$card"
    padding={8}>
    <DateTimePicker
      value={value}
      mode="date"
      display="inline"
      minimumDate={minimumDate}
      onChange={(_event, date) => {
        if (date) {
          onChange(date);
        }
      }}
    />
    <Pressable
      onPress={onDone}
      style={{ alignItems: 'center', padding: 8 }}>
      <Text
        fontWeight="500"
        color="$primary">
        Done
      </Text>
    </Pressable>
  </View>
);

const AndroidDatePicker = ({ value, minimumDate, onChange, onDone }: DatePickerPanelProps) => (
  <DateTimePicker
    value={value}
    mode="date"
    display="default"
    minimumDate={minimumDate}
    onChange={(_event, date) => {
      onDone();
      if (date) {
        onChange(date);
      }
    }}
  />
);

const DatePickerPanel = Platform.OS === 'ios' ? IosDatePicker : AndroidDatePicker;

export const DueDateField = ({ dueDate, onChange }: DueDateFieldProps) => {
  const { t } = useTranslation();
  // oxlint-disable-next-line react/purity -- memoized once per mount as the picker's minimum date
  const today = useMemo(() => new Date(), []);
  const [showPicker, setShowPicker] = useState(false);

  return (
    <FormField label={translateOr(t, 'kanban.task.dueDateLabel', 'Due Date')}>
      <SelectRow
        value={formatDueDate(dueDate)}
        icon="sf:calendar"
        iconSize={16}
        onPress={() => {
          setShowPicker(true);
        }}
      />
      {showPicker ? (
        <DatePickerPanel
          value={dueDate ?? today}
          minimumDate={today}
          onChange={onChange}
          onDone={() => {
            setShowPicker(false);
          }}
        />
      ) : null}
    </FormField>
  );
};
