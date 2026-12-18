import { Button, Form, Input, Select } from '@repo/forms';
import { TASK_KEYS, useTaskList } from '@repo/store';
import type { Board } from '@repo/store';
import { H3, Paragraph, ScrollView, Spinner, Text, XStack, YStack } from '@repo/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { api } from '../../lib/api';
import { useAuthStore } from '../../lib/auth';

const RECENT_TASK_LIMIT = 5;

const firstValue = (value: string | string[]) => (Array.isArray(value) ? (value[0] ?? '') : value);

const LoginForm = () => {
  const setSession = useAuthStore((state) => state.setSession);
  const queryClient = useQueryClient();
  const login = useMutation({
    mutationFn: api.login,
    onSuccess: async (session) => {
      setSession(session);
      // A different user may have signed in: drop the previous user's data.
      await queryClient.invalidateQueries();
    },
  });

  return (
    <Form
      aria-label="Sign in"
      formOptions={{ defaultValues: { email: '' } }}
      onSubmit={(values: { email: string }) => {
        login.mutate(values.email);
      }}>
      <Input
        name="email"
        label="Email"
        placeholder="you@example.com"
        purpose="email"
        disabled={login.isPending}
      />
      {login.error ? <Paragraph color="$red10">{login.error.message}</Paragraph> : null}
      <Button
        accent
        action="submit"
        loading={login.isPending}>
        Sign in
      </Button>
    </Form>
  );
};

const RecentTasks = ({ projectId }: { projectId: string }) => {
  const { data: tasks, isLoading } = useTaskList(api.getTasks, projectId);
  if (isLoading) {
    return <Spinner />;
  }
  const recent = (tasks ?? []).toReversed().slice(0, RECENT_TASK_LIMIT);
  if (recent.length === 0) {
    return <Paragraph color="$color10">No tasks yet.</Paragraph>;
  }
  return (
    <YStack gap="$1">
      {recent.map((task) => (
        <Text key={task._id}>• {task.title}</Text>
      ))}
    </YStack>
  );
};

const requireTitle = ({ value }: { value: string }) => (value.trim() === '' ? 'Required' : undefined);

const AddTaskForm = ({ boardId, projectId }: { boardId: string; projectId: string }) => {
  const queryClient = useQueryClient();
  const [formKey, setFormKey] = useState(0);
  const createTask = useMutation({
    mutationFn: api.createTask,
    onSuccess: async () => {
      setFormKey((key) => key + 1);
      await queryClient.invalidateQueries({ queryKey: TASK_KEYS.all });
    },
  });

  return (
    <Form
      key={formKey}
      aria-label="Add task"
      formOptions={{ defaultValues: { title: '' } }}
      onSubmit={(values: { title: string }) => {
        createTask.mutate({ title: values.title.trim(), board: boardId, project: projectId });
      }}>
      <Input
        name="title"
        label="Task"
        placeholder="What needs doing?"
        disabled={createTask.isPending}
        validators={{ onChange: requireTitle }}
      />
      {createTask.error ? <Paragraph color="$red10">{createTask.error.message}</Paragraph> : null}
      <Button
        accent
        action="submit"
        loading={createTask.isPending}>
        Add task
      </Button>
    </Form>
  );
};

const toOptions = (items: { _id: string; title: string }[]) =>
  items.map(({ _id, title }) => ({ value: _id, label: title }));

const CaptureForm = ({ boards }: { boards: Board[] }) => {
  const [boardId, setBoardId] = useState('');
  const [projectId, setProjectId] = useState('');
  const board = boards.find((candidate) => candidate._id === boardId);

  return (
    <YStack gap="$3">
      <Select
        label="Board"
        placeholder="Choose a board"
        value={boardId}
        onChange={(value) => {
          setBoardId(firstValue(value));
          setProjectId('');
        }}
        options={toOptions(boards)}
      />
      {board ? (
        <Select
          label="Project"
          placeholder="Choose a project"
          value={projectId}
          onChange={(value) => {
            setProjectId(firstValue(value));
          }}
          options={toOptions(board.projects)}
        />
      ) : null}
      {projectId === '' ? null : (
        <>
          <AddTaskForm
            boardId={boardId}
            projectId={projectId}
          />
          <H3 size="$5">Recent</H3>
          <RecentTasks projectId={projectId} />
        </>
      )}
    </YStack>
  );
};

const BoardsLoader = () => {
  const boards = useQuery({ queryKey: ['extension', 'boards'], queryFn: api.getBoards });
  if (boards.error) {
    return <Paragraph color="$red10">{boards.error.message}</Paragraph>;
  }
  return boards.data ? <CaptureForm boards={boards.data} /> : <Spinner />;
};

export const Popup = () => {
  const session = useAuthStore((state) => state.session);
  const clear = useAuthStore((state) => state.clear);

  return (
    <ScrollView
      flex={1}
      backgroundColor="$background">
      <YStack
        padding="$4"
        gap="$3">
        <XStack
          justifyContent="space-between"
          alignItems="center">
          <H3>Quick Capture</H3>
          {session ? (
            <Button
              size="$2"
              onPress={clear}>
              Sign out
            </Button>
          ) : null}
        </XStack>
        {session ? <BoardsLoader /> : <LoginForm />}
      </YStack>
    </ScrollView>
  );
};
