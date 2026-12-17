import { TaskStatus } from '@repo/store';
import { useState } from 'react';

/** Editable field state shared by the create and edit task screens. */
// oxlint-disable-next-line react-doctor/prefer-useReducer -- independent form fields, each bound to its own input
export const useTaskFormState = () => {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState(TaskStatus.TODO);
  const [assigneeId, setAssigneeId] = useState<string | null>(null);
  const [dueDate, setDueDate] = useState<Date | null>(null);

  return {
    title,
    setTitle,
    description,
    setDescription,
    status,
    setStatus,
    assigneeId,
    setAssigneeId,
    dueDate,
    setDueDate,
  };
};

export type TaskFormState = ReturnType<typeof useTaskFormState>;
